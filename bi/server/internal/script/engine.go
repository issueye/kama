package script

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"reflect"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dop251/goja"

	"bi/internal/bizcode"
	"bi/internal/driver"
	"kama/backend/pkg/errcode"
)

// DefaultTimeout 默认单次脚本执行硬超时时间
const DefaultTimeout = 5 * time.Second

// MaxTimeout 最大允许超时时间
const MaxTimeout = 15 * time.Second

// maxSafeJSInt JS number 可精确表示的最大整数（2^53-1），数据源 ID 超出即视为非法。
const maxSafeJSInt = float64(1 << 53)

// Engine 纯 Go 安全嵌入式脚本引擎
type Engine struct {
	httpClient *http.Client
	dbQuery    DBQueryFunc
}

// DBQueryFunc 是脚本访问外部数据库的回调签名，由 service 层装配（避免 script → service 循环依赖）。
// 实现方必须保证只读：SQL 过 Guard、参数走 BindParams、行数收敛在 maxRows 内。
type DBQueryFunc func(ctx context.Context, dsID uint, sqlText string, params map[string]any) (*driver.QueryResult, error)

// SetDBQuery 注入 db.query 回调；未注入时脚本内调用 db.query 将报错。
func (e *Engine) SetDBQuery(fn DBQueryFunc) { e.dbQuery = fn }

type publishGuardKey struct{}

// WithPublishGuard 标记投放（免登录/viewer 受限）上下文（P1-4）：
// 脚本 http.get/post 改走 SSRF 守卫客户端（禁非公网目标），响应体上限 5 MiB
// 且超限报错（登录态为 10 MiB 截断）。db.query 的数据源白名单由 service 层
// 经同一 context 判定（见 service.QueryDataSourceRaw）。
func WithPublishGuard(ctx context.Context) context.Context {
	return context.WithValue(ctx, publishGuardKey{}, true)
}

// PublishGuardFrom 读取投放守卫标记。
func PublishGuardFrom(ctx context.Context) bool {
	v, _ := ctx.Value(publishGuardKey{}).(bool)
	return v
}

// NewEngine 创建脚本引擎实例
func NewEngine() *Engine {
	return &Engine{
		httpClient: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
}

// ScriptResult 是脚本执行后的完整结果包裹
type ScriptResult struct {
	QueryResult *driver.QueryResult `json:"result"`
	Logs        []string            `json:"logs"`
	DurationMs  int64               `json:"durationMs"`
}

// Execute 执行用户脚本代码
func (e *Engine) Execute(ctx context.Context, scriptText string, params map[string]any) (*ScriptResult, error) {
	scriptText = strings.TrimSpace(scriptText)
	if scriptText == "" {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("脚本内容不能为空"))
	}

	t0 := time.Now()
	vm := goja.New()

	// 1. 设置执行超时与中断保护
	timeout := DefaultTimeout
	if deadline, ok := ctx.Deadline(); ok {
		if d := time.Until(deadline); d > 0 && d < MaxTimeout {
			timeout = d
		}
	}
	ctxTimeout, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	// 投放上下文：http 目标走 SSRF 守卫、响应体上限收紧（P1-4）。
	publishGuard := PublishGuardFrom(ctx)
	httpClient := e.httpClient
	maxBody := int64(10 * 1024 * 1024)
	if publishGuard {
		httpClient = driver.GuardedHTTPClient(10*time.Second, false)
		maxBody = 5 << 20
	}
	readBody := func(resp *http.Response) []byte {
		bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
		if int64(len(bodyBytes)) > maxBody {
			if publishGuard {
				panic(vm.ToValue("http 响应体超过投放上限 5 MiB"))
			}
			bodyBytes = bodyBytes[:maxBody]
		}
		return bodyBytes
	}

	// 监听中断
	stopInterrupt := make(chan struct{})
	defer close(stopInterrupt)

	go func() {
		select {
		case <-ctxTimeout.Done():
			vm.Interrupt(errors.New("script execution timeout exceeded"))
		case <-stopInterrupt:
		}
	}()

	// 2. 注入 console 日志收集
	var logs []string
	consoleObj := vm.NewObject()
	_ = consoleObj.Set("log", func(call goja.FunctionCall) goja.Value {
		var parts []string
		for _, arg := range call.Arguments {
			parts = append(parts, formatGojaValue(arg))
		}
		logs = append(logs, strings.Join(parts, " "))
		return goja.Undefined()
	})
	_ = consoleObj.Set("warn", func(call goja.FunctionCall) goja.Value {
		var parts []string
		for _, arg := range call.Arguments {
			parts = append(parts, formatGojaValue(arg))
		}
		logs = append(logs, "[WARN] "+strings.Join(parts, " "))
		return goja.Undefined()
	})
	_ = consoleObj.Set("error", func(call goja.FunctionCall) goja.Value {
		var parts []string
		for _, arg := range call.Arguments {
			parts = append(parts, formatGojaValue(arg))
		}
		logs = append(logs, "[ERROR] "+strings.Join(parts, " "))
		return goja.Undefined()
	})
	_ = vm.Set("console", consoleObj)

	// 3. 注入 params 参数
	if params == nil {
		params = make(map[string]any)
	}
	_ = vm.Set("params", params)

	// 4. 注入内置安全 http 客户端
	httpObj := vm.NewObject()
	_ = httpObj.Set("get", func(call goja.FunctionCall) goja.Value {
		url := call.Argument(0).String()
		if !strings.HasPrefix(url, "http://") && !strings.HasPrefix(url, "https://") {
			panic(vm.ToValue("http.get: 仅支持 http 或 https 协议 URL"))
		}
		req, err := http.NewRequestWithContext(ctxTimeout, http.MethodGet, url, nil)
		if err != nil {
			panic(vm.ToValue(fmt.Sprintf("http.get request error: %v", err)))
		}
		if len(call.Arguments) > 1 && !goja.IsUndefined(call.Argument(1)) && !goja.IsNull(call.Argument(1)) {
			if headers, ok := call.Argument(1).Export().(map[string]any); ok {
				for k, v := range headers {
					req.Header.Set(k, fmt.Sprintf("%v", v))
				}
			}
		}
		resp, err := httpClient.Do(req)
		if err != nil {
			panic(vm.ToValue(fmt.Sprintf("http.get execute error: %v", err)))
		}
		defer resp.Body.Close()
		bodyBytes := readBody(resp)
		var parsed any
		if json.Unmarshal(bodyBytes, &parsed) == nil {
			return vm.ToValue(parsed)
		}
		return vm.ToValue(string(bodyBytes))
	})

	_ = httpObj.Set("post", func(call goja.FunctionCall) goja.Value {
		url := call.Argument(0).String()
		if !strings.HasPrefix(url, "http://") && !strings.HasPrefix(url, "https://") {
			panic(vm.ToValue("http.post: 仅支持 http 或 https 协议 URL"))
		}
		var bodyReader io.Reader
		if len(call.Arguments) > 1 {
			bodyVal := call.Argument(1).Export()
			if bs, err := json.Marshal(bodyVal); err == nil {
				bodyReader = bytes.NewReader(bs)
			}
		}
		req, err := http.NewRequestWithContext(ctxTimeout, http.MethodPost, url, bodyReader)
		if err != nil {
			panic(vm.ToValue(fmt.Sprintf("http.post request error: %v", err)))
		}
		req.Header.Set("Content-Type", "application/json")
		if len(call.Arguments) > 2 && !goja.IsUndefined(call.Argument(2)) && !goja.IsNull(call.Argument(2)) {
			if headers, ok := call.Argument(2).Export().(map[string]any); ok {
				for k, v := range headers {
					req.Header.Set(k, fmt.Sprintf("%v", v))
				}
			}
		}
		resp, err := httpClient.Do(req)
		if err != nil {
			panic(vm.ToValue(fmt.Sprintf("http.post execute error: %v", err)))
		}
		defer resp.Body.Close()
		bodyBytes := readBody(resp)
		var parsed any
		if json.Unmarshal(bodyBytes, &parsed) == nil {
			return vm.ToValue(parsed)
		}
		return vm.ToValue(string(bodyBytes))
	})
	_ = vm.Set("http", httpObj)

	// 4.5 注入内置数据库查询 db.query(datasourceId, sql, params)
	// 只读查询委托给 service 层钩子（Guard + BindParams + 行数上限），ctx 与脚本共用超时。
	dbObj := vm.NewObject()
	_ = dbObj.Set("query", func(call goja.FunctionCall) goja.Value {
		if e.dbQuery == nil {
			panic(vm.ToValue("db.query 未启用：脚本数据库查询能力未配置"))
		}
		dsID := exportDataSourceID(call.Argument(0))
		if dsID == 0 {
			panic(vm.ToValue("db.query: 第 1 个参数必须是有效的数据源 ID（正整数）"))
		}
		sqlText := strings.TrimSpace(call.Argument(1).String())
		if sqlText == "" {
			panic(vm.ToValue("db.query: 第 2 个参数 SQL 语句不能为空"))
		}
		values := map[string]any{}
		if len(call.Arguments) > 2 && !goja.IsUndefined(call.Argument(2)) && !goja.IsNull(call.Argument(2)) {
			if m, ok := call.Argument(2).Export().(map[string]any); ok {
				values = m
			}
		}
		res, err := e.dbQuery(ctxTimeout, dsID, sqlText, values)
		if err != nil {
			panic(vm.ToValue("db.query 执行失败: " + err.Error()))
		}
		return vm.ToValue(map[string]any{
			"columns":   res.Columns,
			"rows":      res.Rows,
			"total":     res.Total,
			"truncated": res.Truncated,
			"elapsedMs": res.ElapsedMs,
		})
	})
	_ = vm.Set("db", dbObj)

	// 5. 包装并执行脚本。优先用 goja parser 静态判定顶层 return / main 声明，
	//    避免注释、字符串与嵌套函数中的 "return" 误触发包装；解析失败时回退旧关键字启发式
	//    （脚本若真有语法错误，RunString 会以真实错误信息失败）。
	shape, shapeOK := analyzeShape(scriptText)
	var wrappedScript string
	switch {
	case shapeOK:
		switch {
		case shape.topReturn:
			wrappedScript = fmt.Sprintf("(function(params) {\n%s\n})(params);", scriptText)
		case shape.declaresMain && !shape.callsMain:
			wrappedScript = fmt.Sprintf("%s\n;main(params);", scriptText)
		default:
			// 顶层表达式语句直接作为脚本完成值返回
			wrappedScript = scriptText
		}
	case strings.Contains(scriptText, "function main"):
		wrappedScript = fmt.Sprintf("%s\n;main(params);", scriptText)
	case strings.Contains(scriptText, "return "):
		wrappedScript = fmt.Sprintf("(function(params) {\n%s\n})(params);", scriptText)
	default:
		wrappedScript = scriptText
	}

	val, err := vm.RunString(wrappedScript)
	elapsed := time.Since(t0).Milliseconds()

	if err != nil {
		if ctxTimeout.Err() == context.DeadlineExceeded || strings.Contains(err.Error(), "timeout") {
			return nil, errcode.New(bizcode.B0513, errcode.WithMsg("脚本执行超时(>5s)，已自动熔断终止"))
		}
		return nil, errcode.New(bizcode.B0514, errcode.WithMsg("脚本执行异常: "+err.Error()))
	}
	if val == nil || goja.IsUndefined(val) {
		return nil, errcode.New(bizcode.B0514, errcode.WithMsg(
			"脚本未返回数据：请 return 结果，或定义 function main(params) 并在其中 return"))
	}

	// 6. 结果智能规整为标准 QueryResult
	// goja 会把注入的 Go 原生容器（如 db.query 结果 []map[string]any）原样吐回，
	// 先经 JSON 往返统一为 []any / map[string]any 通用形态，再做形态规整。
	qr := normalizeExportedToQueryResult(normalizeJSONShape(val.Export()), elapsed)

	return &ScriptResult{
		QueryResult: qr,
		Logs:        logs,
		DurationMs:  elapsed,
	}, nil
}

// normalizeJSONShape 将任意 Go 导出值经 JSON 序列化往返，归一为 JSON 通用形态
// （数组 → []any、对象 → map[string]any、整数 → float64）；失败时原样返回。
func normalizeJSONShape(v any) any {
	if v == nil {
		return nil
	}
	bs, err := json.Marshal(v)
	if err != nil {
		return v
	}
	var out any
	if err := json.Unmarshal(bs, &out); err != nil {
		return v
	}
	return out
}

// exportDataSourceID 将 JS 传入的数据源 ID 归一为 uint；无法解析时返回 0（视为无效）。
func exportDataSourceID(v goja.Value) uint {
	if v == nil || goja.IsUndefined(v) || goja.IsNull(v) {
		return 0
	}
	switch n := v.Export().(type) {
	case int:
		if n > 0 {
			return uint(n)
		}
	case int64:
		if n > 0 {
			return uint(n)
		}
	case float64:
		// 必须是正整数语义（拒绝 2.9 之类的小数截断），且不超出安全整数范围
		if n > 0 && n == math.Trunc(n) && n <= maxSafeJSInt {
			return uint(n)
		}
	case string:
		if parsed, err := strconv.ParseUint(strings.TrimSpace(n), 10, 64); err == nil && parsed > 0 {
			return uint(parsed)
		}
	}
	return 0
}

func formatGojaValue(v goja.Value) string {
	if v == nil || goja.IsUndefined(v) {
		return "undefined"
	}
	if goja.IsNull(v) {
		return "null"
	}
	exported := v.Export()
	switch val := exported.(type) {
	case string:
		return val
	case map[string]any, []any:
		if bs, err := json.Marshal(val); err == nil {
			return string(bs)
		}
	}
	return fmt.Sprintf("%v", exported)
}

// unwrapRawPayload 递归解包常见包装层（如 { data: [...] } 或 { result: [...] }）
func unwrapRawPayload(raw any) any {
	if m, ok := raw.(map[string]any); ok {
		// 如果已经是标准 { columns, rows }，不解包
		if _, hasRows := m["rows"]; hasRows {
			if _, hasCols := m["columns"]; hasCols {
				return raw
			}
		}
		// 检查常用包装字段
		wrapperKeys := []string{"data", "result", "list", "items", "payload", "response"}
		for _, key := range wrapperKeys {
			if child, exists := m[key]; exists && child != nil {
				if _, isSlice := child.([]any); isSlice {
					return unwrapRawPayload(child)
				}
				if cm, isMap := child.(map[string]any); isMap && len(cm) > 0 {
					return unwrapRawPayload(child)
				}
			}
		}
	}
	return raw
}

// normalizeExportedToQueryResult 将任意 JS 输出智能转换为规范的 QueryResult
func normalizeExportedToQueryResult(raw any, elapsedMs int64) *driver.QueryResult {
	res := &driver.QueryResult{
		ElapsedMs:   elapsedMs,
		RefreshedAt: time.Now().UTC(),
	}

	raw = unwrapRawPayload(raw)

	if raw == nil {
		res.Columns = []driver.Column{{Name: "value", DataType: "STRING"}}
		res.Rows = []map[string]any{}
		res.Total = 0
		return res
	}

	// 1. 若输出已经是标准结构 { columns: [...], rows: [...] }
	if m, ok := raw.(map[string]any); ok {
		if rawRows, hasRows := m["rows"]; hasRows {
			if sliceRows, isSlice := rawRows.([]any); isSlice {
				var finalRows []map[string]any
				for _, r := range sliceRows {
					if rm, isMap := r.(map[string]any); isMap {
						finalRows = append(finalRows, rm)
					}
				}
				res.Rows = finalRows
				res.Total = int64(len(finalRows))

				if rawCols, hasCols := m["columns"]; hasCols {
					if sliceCols, isCols := rawCols.([]any); isCols {
						for _, c := range sliceCols {
							if cm, isMap := c.(map[string]any); isMap {
								name := fmt.Sprintf("%v", cm["name"])
								dt := "STRING"
								if d, ok := cm["dataType"]; ok {
									dt = strings.ToUpper(fmt.Sprintf("%v", d))
								}
								res.Columns = append(res.Columns, driver.Column{Name: name, DataType: dt})
							}
						}
					}
				}
				if len(res.Columns) == 0 && len(res.Rows) > 0 {
					// 未声明列时按推断处理：行扁平化 + 点路径叶列
					res.Rows = flattenRows(res.Rows)
					res.Columns = inferColumnsFromRows(res.Rows)
				}
				return res
			}
		}
	}

	// 2. 若输出是数组
	if slice, ok := raw.([]any); ok {
		if len(slice) == 0 {
			res.Columns = []driver.Column{{Name: "value", DataType: "STRING"}}
			res.Rows = []map[string]any{}
			res.Total = 0
			return res
		}

		// 2.1 二维数组
		if firstSlice, isSlice := slice[0].([]any); isSlice {
			var headers []string
			startIndex := 0
			// 探测首行是否为全字符串表头
			allStr := len(firstSlice) > 0
			for _, item := range firstSlice {
				if _, ok := item.(string); !ok {
					allStr = false
					break
				}
			}
			if allStr && len(slice) > 1 {
				for _, item := range firstSlice {
					headers = append(headers, fmt.Sprintf("%v", item))
				}
				startIndex = 1
			} else {
				for i := range firstSlice {
					headers = append(headers, fmt.Sprintf("col_%d", i+1))
				}
			}

			var rows []map[string]any
			for i := startIndex; i < len(slice); i++ {
				if rowSlice, ok := slice[i].([]any); ok {
					rm := make(map[string]any)
					for hIdx, hName := range headers {
						if hIdx < len(rowSlice) {
							rm[hName] = rowSlice[hIdx]
						} else {
							rm[hName] = nil
						}
					}
					rows = append(rows, rm)
				}
			}
			res.Rows = flattenRows(rows)
			res.Total = int64(len(rows))
			res.Columns = inferColumnsFromRows(res.Rows)
			return res
		}

		// 2.2 对象数组或标量数组
		var rows []map[string]any
		for _, item := range slice {
			if m, isMap := item.(map[string]any); isMap {
				rows = append(rows, m)
			} else {
				rows = append(rows, map[string]any{"value": item})
			}
		}
		res.Rows = flattenRows(rows)
		res.Total = int64(len(rows))
		res.Columns = inferColumnsFromRows(res.Rows)
		return res
	}

	// 3. 若输出是单个对象 map[string]any（嵌套对象展开为点路径叶列，供组件按 jsonPath 绑定）
	if m, ok := raw.(map[string]any); ok {
		res.Rows = flattenRows([]map[string]any{m})
		res.Total = 1
		res.Columns = inferColumnsFromRows(res.Rows)
		return res
	}

	// 4. 其余标量（数字、字符串、布尔等）
	res.Rows = []map[string]any{{"value": raw}}
	res.Total = 1
	res.Columns = []driver.Column{
		{Name: "value", DataType: inferDataType(raw)},
	}
	return res
}

// flattenRow 递归展开嵌套对象为点路径叶列（如 start.count），数组与非空对象之外的值作为叶子；
// 空对象保留为 OBJECT 叶。与既有字面量键冲突时（如已有 "a.b" 键），保留先出现的值。
func flattenRow(prefix string, m map[string]any, out map[string]any) {
	for k, v := range m {
		key := k
		if prefix != "" {
			key = prefix + "." + k
		}
		if child, isMap := v.(map[string]any); isMap && len(child) > 0 {
			flattenRow(key, child, out)
			continue
		}
		if _, exists := out[key]; !exists {
			out[key] = v
		}
	}
}

// flattenRows 将行集合的嵌套对象扁平化为点路径结构，供列推断与组件 jsonPath 绑定。
func flattenRows(rows []map[string]any) []map[string]any {
	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		flat := make(map[string]any, len(r))
		flattenRow("", r, flat)
		out = append(out, flat)
	}
	return out
}

func inferColumnsFromRows(rows []map[string]any) []driver.Column {
	if len(rows) == 0 {
		return []driver.Column{{Name: "value", DataType: "STRING"}}
	}

	colMap := make(map[string]string)
	var keys []string

	for _, row := range rows {
		for k, v := range row {
			if _, exists := colMap[k]; !exists {
				colMap[k] = inferDataType(v)
				keys = append(keys, k)
			}
		}
	}

	// 稳定排序字段
	sort.Strings(keys)

	var cols []driver.Column
	for _, k := range keys {
		cols = append(cols, driver.Column{
			Name:     k,
			DataType: colMap[k],
		})
	}
	return cols
}

func inferDataType(v any) string {
	if v == nil {
		return "STRING"
	}
	switch reflect.TypeOf(v).Kind() {
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64,
		reflect.Float32, reflect.Float64:
		return "NUMBER"
	case reflect.Bool:
		return "BOOL"
	case reflect.Slice, reflect.Array:
		return "ARRAY"
	case reflect.Map:
		return "OBJECT"
	default:
		return "STRING"
	}
}
