package driver

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"kama/backend/pkg/errcode"
)

// HTTPRequestConfig 支持在数据集 sqlText 中使用 JSON 声明高级 HTTP 请求
type HTTPRequestConfig struct {
	URL      string            `json:"url"`
	Method   string            `json:"method"`
	Headers  map[string]string `json:"headers"`
	Body     any               `json:"body"`
	DataPath string            `json:"dataPath"` // 用于提取表格数据的 JSON 路径，如 "data.list"
}

// TestHTTPConnection 探活 HTTP 数据源连通性并返回状态
func TestHTTPConnection(ctx context.Context, ds *entity.BiDataSource, password string) (elapsedMs int64, serverInfo string, err error) {
	baseURL := strings.TrimSpace(ds.Host)
	if baseURL == "" {
		return 0, "", errcode.New(errcode.A0100, errcode.WithMsg("HTTP 数据源 Base URL 不能为空"))
	}
	if !strings.HasPrefix(baseURL, "http://") && !strings.HasPrefix(baseURL, "https://") {
		baseURL = "http://" + baseURL
	}

	t0 := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL, nil)
	if err != nil {
		return 0, "", errcode.New(bizcode.B0500, errcode.WithMsg("创建 HTTP 探活请求失败: "+err.Error()))
	}

	injectAuthAndHeaders(req, ds, password, nil)

	client := &http.Client{
		Timeout: 10 * time.Second,
	}

	resp, err := client.Do(req)
	elapsed := time.Since(t0).Milliseconds()
	if err != nil {
		return elapsed, "", errcode.New(bizcode.B0500, errcode.WithMsg("HTTP 连接失败: "+err.Error()))
	}
	defer resp.Body.Close()

	info := fmt.Sprintf("%s %s (Status %d)", resp.Proto, resp.Status, resp.StatusCode)
	return elapsed, info, nil
}

// HTTP 响应体与超时上限（P1-4）：登录态放宽、投放态收紧，防大响应/慢响应拖垮投放通道。
const (
	httpLoginMaxBodyBytes   = 10 << 20 // 10 MiB
	httpPublishMaxBodyBytes = 5 << 20  // 5 MiB
	httpPublishTimeout      = 10 * time.Second
)

// ExecuteHTTPRequest 执行 HTTP 数据集取数（登录态：设计器/预览）并解析为标准 QueryResult。
// 目标不做公网限制（内网 API 是合法数据源），仅响应体上限 10 MiB、超时 30s。
func ExecuteHTTPRequest(ctx context.Context, ds *entity.BiDataSource, password string, reqText string, declared []DatasetParam, values map[string]any) (*QueryResult, error) {
	return executeHTTPRequest(ctx, ds, password, reqText, declared, values, false)
}

// ExecuteHTTPRequestPublish 是投放（免登录/viewer 受限）上下文的 HTTP 取数（P1-4）：
// 目标限于声明 URL（重定向限同源、最多 5 跳），且解析后地址禁非公网（SSRF 守卫，
// 见 ssrf.go），响应体上限 5 MiB、超时 10s。
func ExecuteHTTPRequestPublish(ctx context.Context, ds *entity.BiDataSource, password string, reqText string, declared []DatasetParam, values map[string]any) (*QueryResult, error) {
	return executeHTTPRequest(ctx, ds, password, reqText, declared, values, true)
}

func executeHTTPRequest(ctx context.Context, ds *entity.BiDataSource, password string, reqText string, declared []DatasetParam, values map[string]any, publish bool) (*QueryResult, error) {
	t0 := time.Now()

	cfg, err := parseHTTPRequestConfig(reqText, declared, values)
	if err != nil {
		return nil, err
	}

	targetURL := resolveTargetURL(ds.Host, cfg.URL)
	method := strings.ToUpper(strings.TrimSpace(cfg.Method))
	if method == "" {
		method = http.MethodGet
	}

	var bodyReader io.Reader
	if cfg.Body != nil && method != http.MethodGet {
		switch b := cfg.Body.(type) {
		case string:
			bodyReader = strings.NewReader(b)
		default:
			bs, err := json.Marshal(b)
			if err != nil {
				return nil, errcode.New(errcode.A0100, errcode.WithMsg("请求 Body 格式化失败: "+err.Error()))
			}
			bodyReader = bytes.NewReader(bs)
		}
	}

	if publish {
		if err := ValidatePublicURL(targetURL); err != nil {
			return nil, err
		}
	}

	req, err := http.NewRequestWithContext(ctx, method, targetURL, bodyReader)
	if err != nil {
		return nil, errcode.New(bizcode.B0500, errcode.WithMsg("创建 HTTP 请求失败: "+err.Error()))
	}

	injectAuthAndHeaders(req, ds, password, cfg.Headers)

	client := &http.Client{Timeout: 30 * time.Second}
	maxBody := int64(httpLoginMaxBodyBytes)
	if publish {
		client = GuardedHTTPClient(httpPublishTimeout, true)
		maxBody = httpPublishMaxBodyBytes
	}

	resp, err := client.Do(req)
	if err != nil {
		// SSRF 守卫拒绝（B0544）原样透出，不吞成通用连接失败；
		// http.Client 会把 CheckRedirect/拨号错误包进 *url.Error，需解包判定。
		if be := ssrfBizError(err); be != nil {
			return nil, be
		}
		return nil, errcode.New(bizcode.B0500, errcode.WithMsg("HTTP 请求执行失败: "+err.Error()))
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
	if err != nil {
		return nil, errcode.New(bizcode.B0500, errcode.WithMsg("读取 HTTP 响应失败: "+err.Error()))
	}
	if int64(len(respBody)) > maxBody {
		return nil, errcode.New(bizcode.B0500,
			errcode.WithMsg(fmt.Sprintf("HTTP 响应体超过上限 %d MiB", maxBody>>20)))
	}

	if resp.StatusCode >= 400 {
		return nil, errcode.New(bizcode.B0500, errcode.WithMsg(fmt.Sprintf("HTTP 接口返回错误状态码 %d: %s", resp.StatusCode, string(respBody))))
	}

	columns, rows, err := parseJSONToRows(respBody, cfg.DataPath)
	if err != nil {
		return nil, err
	}

	elapsed := time.Since(t0).Milliseconds()
	return &QueryResult{
		Columns:   columns,
		Rows:      rows,
		Total:     int64(len(rows)),
		ElapsedMs: elapsed,
	}, nil
}

// AnalyzeHTTPColumns 推断 HTTP 数据集的字段元数据
func AnalyzeHTTPColumns(ctx context.Context, ds *entity.BiDataSource, password string, reqText string, declared []DatasetParam, values map[string]any) ([]Column, error) {
	qr, err := ExecuteHTTPRequest(ctx, ds, password, reqText, declared, values)
	if err != nil {
		return nil, err
	}
	return qr.Columns, nil
}

func injectAuthAndHeaders(req *http.Request, ds *entity.BiDataSource, password string, customHeaders map[string]string) {
	req.Header.Set("Accept", "application/json, text/plain, */*")
	if req.Body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	// 1. 数据源级公共 Headers
	if ds.ExtraParams != "" {
		var headers map[string]string
		if err := json.Unmarshal([]byte(ds.ExtraParams), &headers); err == nil {
			for k, v := range headers {
				req.Header.Set(k, v)
			}
		}
	}

	// 2. Token 鉴权
	if password != "" {
		req.Header.Set("Authorization", "Bearer "+password)
	}

	// 3. 数据集级自定义 Headers
	for k, v := range customHeaders {
		req.Header.Set(k, v)
	}
}

func resolveTargetURL(baseURL, path string) string {
	base := strings.TrimSpace(baseURL)
	if !strings.HasPrefix(base, "http://") && !strings.HasPrefix(base, "https://") {
		base = "http://" + base
	}
	p := strings.TrimSpace(path)
	if strings.HasPrefix(p, "http://") || strings.HasPrefix(p, "https://") {
		return p
	}
	base = strings.TrimRight(base, "/")
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	return base + p
}

func parseHTTPRequestConfig(reqText string, declared []DatasetParam, values map[string]any) (*HTTPRequestConfig, error) {
	trimmed := strings.TrimSpace(reqText)
	if trimmed == "" {
		trimmed = "/"
	}

	var cfg HTTPRequestConfig
	if strings.HasPrefix(trimmed, "{") && strings.HasSuffix(trimmed, "}") {
		if err := json.Unmarshal([]byte(trimmed), &cfg); err == nil && cfg.URL != "" {
			// 将 params 替换到 URL 和 Body 中
			cfg.URL = replaceParamsInString(cfg.URL, declared, values, true)
			if bodyStr, ok := cfg.Body.(string); ok {
				cfg.Body = replaceParamsInString(bodyStr, declared, values, false)
			}
			return &cfg, nil
		}
	}

	// 纯路径/URL 格式
	urlWithParams := replaceParamsInString(trimmed, declared, values, true)
	return &HTTPRequestConfig{
		URL:    urlWithParams,
		Method: http.MethodGet,
	}, nil
}

func replaceParamsInString(raw string, declared []DatasetParam, values map[string]any, urlEncode bool) string {
	result := raw
	for _, p := range declared {
		placeholder := ":" + p.Name
		val := p.DefaultValue
		if v, ok := values[p.Name]; ok && v != nil {
			val = fmt.Sprintf("%v", v)
		}
		if urlEncode {
			val = url.QueryEscape(val)
		}
		result = strings.ReplaceAll(result, placeholder, val)
	}
	return result
}

// parseJSONToRows 将任意 JSON 响应提取并展平为统一的 Table 行列结构
func parseJSONToRows(body []byte, dataPath string) ([]Column, []map[string]any, error) {
	var raw any
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, nil, errcode.New(bizcode.B0500, errcode.WithMsg("响应非合法 JSON: "+err.Error()))
	}

	target := extractDataByPath(raw, dataPath)
	if target == nil {
		target = findFirstArray(raw)
	}

	var list []map[string]any

	switch v := target.(type) {
	case []any:
		for _, item := range v {
			if m, ok := item.(map[string]any); ok {
				list = append(list, m)
			} else {
				list = append(list, map[string]any{"value": item})
			}
		}
	case map[string]any:
		list = append(list, v)
	default:
		list = append(list, map[string]any{"value": target})
	}

	if len(list) == 0 {
		return []Column{}, []map[string]any{}, nil
	}

	// 提取全部列名
	colMap := map[string]string{}
	for _, row := range list {
		for k, val := range row {
			if _, exists := colMap[k]; !exists {
				colMap[k] = inferType(val)
			}
		}
	}

	// 保持确定性的列顺序
	var colNames []string
	for k := range colMap {
		colNames = append(colNames, k)
	}
	sort.Strings(colNames)

	var cols []Column
	for _, name := range colNames {
		cols = append(cols, Column{
			Name:     name,
			DataType: colMap[name],
		})
	}

	return cols, list, nil
}

func extractDataByPath(data any, path string) any {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil
	}
	parts := strings.Split(path, ".")
	curr := data
	for _, part := range parts {
		if part == "" {
			continue
		}
		if m, ok := curr.(map[string]any); ok {
			curr = m[part]
		} else {
			return nil
		}
	}
	return curr
}

func findFirstArray(data any) any {
	if arr, ok := data.([]any); ok {
		return arr
	}
	if m, ok := data.(map[string]any); ok {
		// 优先查找常见数据字段名
		for _, key := range []string{"data", "list", "items", "rows", "records", "result"} {
			if sub, exists := m[key]; exists {
				if arr, ok := sub.([]any); ok {
					return arr
				}
				if innerMap, ok := sub.(map[string]any); ok {
					for _, k2 := range []string{"list", "items", "rows", "records"} {
						if arr2, ok := innerMap[k2].([]any); ok {
							return arr2
						}
					}
				}
			}
		}
		// 遍历任意属性中的第一个数组
		for _, val := range m {
			if arr, ok := val.([]any); ok {
				return arr
			}
		}
	}
	return data
}

func inferType(val any) string {
	if val == nil {
		return "TEXT"
	}
	switch val.(type) {
	case bool:
		return "BOOLEAN"
	case int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64:
		return "INTEGER"
	case float32, float64:
		return "REAL"
	default:
		return "TEXT"
	}
}

// ssrfBizError 从 http.Client 的包装错误中解出 SSRF 守卫的 B0544（无则 nil）。
func ssrfBizError(err error) error {
	var be *errcode.BizError
	if errors.As(err, &be) && be.Code.Code == bizcode.B0544.Code {
		return be
	}
	return nil
}
