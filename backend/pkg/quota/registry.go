// Package quota 是 Aluka Cloud 生态的通用配额门禁共享包。
//
// 各业务系统（bi / cc / admin_template …）通过一份 license-registry.json
// 声明式描述自己的配额键、功能键、版本预设与受配额限制的资源路径，
// 由本包解析成 Registry 后，配合 gin 中间件自动拦截创建类请求：
// 业务 Service 零侵入，新增系统只需新增一份 JSON 文件。
//
// 同一份注册文件同时被 license 签发端消费：签发时按白名单与版本预设校验，
// 防止内部误签"未知配额键 / 降配"的授权。
package quota

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strings"
)

// Registry 是从 license-registry.json 加载的注册信息。
type Registry struct {
	System      string                `json:"system"`         // 系统标识，如 "bi"
	SystemName  string                `json:"systemName"`     // 系统中文名
	Version     string                `json:"version"`        // 注册文件版本，如 "1.0"
	Editions    map[string]Edition    `json:"editions"`       // 版本预设（配额/功能矩阵）
	QuotaDefs   map[string]QuotaDef   `json:"quotaDefs"`      // 配额键定义（label/unit）
	FeatureDefs map[string]FeatureDef `json:"featureDefs"`    // 功能键定义（label）
	Resources   []QuotaResource       `json:"quotaResources"` // 受配额限制的资源路径规则
}

// Edition 是一个版本的配额/功能预设；配额 -1 表示无限。
type Edition struct {
	Name     string         `json:"name"`     // 版本中文名
	Quotas   map[string]int `json:"quotas"`   // 配额预设
	Features []string       `json:"features"` // 功能预设
}

// QuotaDef 描述一个配额键的展示信息。
type QuotaDef struct {
	Label string `json:"label"`
	Unit  string `json:"unit"`
}

// FeatureDef 描述一个功能键的展示信息。
type FeatureDef struct {
	Label string `json:"label"`
}

// QuotaResource 把"创建某类资源"的请求路径映射到一个配额键。
// PathPattern 是方法+路径联合正则，如 "^POST /api/screens$"。
type QuotaResource struct {
	QuotaKey    string `json:"quotaKey"`
	PathPattern string `json:"pathPattern"`
}

// ParseRegistry 严格解析注册文件 JSON 并做结构校验；失败时返回可读错误。
// 未知字段、重复 JSON 对象键和尾随 JSON 都会被拒绝。调用方（例如 Store.List）
// 可以在自己的边界决定是否跳过损坏文件，但解析器自身不会静默忽略错误。
func ParseRegistry(data []byte) (*Registry, error) {
	if len(bytes.TrimSpace(data)) == 0 {
		return nil, fmt.Errorf("quota: 注册文件为空")
	}
	if err := rejectDuplicateJSONKeys(data); err != nil {
		return nil, fmt.Errorf("quota: 注册文件解析失败: %w", err)
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var r Registry
	if err := dec.Decode(&r); err != nil {
		return nil, fmt.Errorf("quota: 注册文件解析失败: %w", err)
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		if err == nil {
			return nil, fmt.Errorf("quota: 注册文件解析失败: JSON 对象后存在多余内容")
		}
		return nil, fmt.Errorf("quota: 注册文件解析失败: %w", err)
	}
	if err := ValidateRegistry(&r); err != nil {
		return nil, err
	}
	return &r, nil
}

// rejectDuplicateJSONKeys uses a token walk so duplicate object members are not
// silently overwritten by encoding/json. It rejects duplicates everywhere in
// the document, which is the safest contract for an authorization registry.
func rejectDuplicateJSONKeys(data []byte) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	var walk func() error
	walk = func() error {
		tok, err := dec.Token()
		if err != nil {
			return err
		}
		delim, ok := tok.(json.Delim)
		if !ok {
			return nil
		}
		switch delim {
		case '{':
			seen := make(map[string]struct{})
			for dec.More() {
				keyTok, err := dec.Token()
				if err != nil {
					return err
				}
				key, ok := keyTok.(string)
				if !ok {
					return fmt.Errorf("JSON 对象键不是字符串")
				}
				if _, exists := seen[key]; exists {
					return fmt.Errorf("JSON 对象包含重复键 %q", key)
				}
				seen[key] = struct{}{}
				if err := walk(); err != nil {
					return err
				}
			}
			_, err = dec.Token()
			return err
		case '[':
			for dec.More() {
				if err := walk(); err != nil {
					return err
				}
			}
			_, err = dec.Token()
			return err
		default:
			return fmt.Errorf("JSON 出现意外分隔符 %q", delim)
		}
	}
	if err := walk(); err != nil {
		return err
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		if err == nil {
			return fmt.Errorf("JSON 对象后存在多余内容")
		}
		return err
	}
	return nil
}

// ValidateRegistry 校验注册文件的结构完整性：
//   - system 命名安全；通配注册表必须显式使用 system="*"；
//   - edition、quota、feature 键名非空且符合稳定命名格式；
//   - 每个版本的配额预设必须完整且仅覆盖 quotaDefs；
//   - 版本内声明的功能键必须在 featureDefs 中，且不重复；
//   - 配额值必须为正数或 -1（无限）；
//   - 资源路径正则必须合法、只允许 POST/PUT，且配额键必须存在于 quotaDefs。
func ValidateRegistry(r *Registry) error {
	if r == nil {
		return fmt.Errorf("quota: 注册文件为空")
	}
	if strings.TrimSpace(r.System) == "" {
		return fmt.Errorf("quota: 注册文件缺少 system 字段")
	}
	if r.System != "*" {
		if err := validateRegistryIdentifier("system", r.System); err != nil {
			return fmt.Errorf("quota: %w", err)
		}
	}
	if len(r.QuotaDefs) == 0 {
		return fmt.Errorf("quota: %s 注册文件缺少 quotaDefs", r.System)
	}
	if len(r.Editions) == 0 {
		return fmt.Errorf("quota: %s 注册文件缺少 editions", r.System)
	}
	if len(r.FeatureDefs) == 0 {
		return fmt.Errorf("quota: %s 注册文件缺少 featureDefs", r.System)
	}
	for key, def := range r.QuotaDefs {
		if err := validateRegistryIdentifier("配额键", key); err != nil {
			return fmt.Errorf("quota: %s %w", r.System, err)
		}
		if strings.TrimSpace(def.Label) == "" {
			return fmt.Errorf("quota: %s 配额键 %q 缺少 label", r.System, key)
		}
	}
	for key, def := range r.FeatureDefs {
		if err := validateRegistryIdentifier("功能键", key); err != nil {
			return fmt.Errorf("quota: %s %w", r.System, err)
		}
		if strings.TrimSpace(def.Label) == "" {
			return fmt.Errorf("quota: %s 功能键 %q 缺少 label", r.System, key)
		}
	}

	// 版本预设完整性：每个版本都必须为全部配额键给出预设值，且不能夹带未知键。
	for name, ed := range r.Editions {
		if err := validateRegistryIdentifier("edition", name); err != nil {
			return fmt.Errorf("quota: %s %w", r.System, err)
		}
		if strings.TrimSpace(ed.Name) == "" {
			return fmt.Errorf("quota: %s 版本 %q 缺少 name", r.System, name)
		}
		if len(ed.Quotas) != len(r.QuotaDefs) {
			return fmt.Errorf("quota: %s 版本 %q 配额预设数量为 %d，应与 quotaDefs 的 %d 一致", r.System, name, len(ed.Quotas), len(r.QuotaDefs))
		}
		for key, limit := range ed.Quotas {
			if _, ok := r.QuotaDefs[key]; !ok {
				return fmt.Errorf("quota: %s 版本 %q 配额键 %q 未在 quotaDefs 中定义", r.System, name, key)
			}
			if limit == 0 || limit < -1 {
				return fmt.Errorf("quota: %s 版本 %q 配额 %q 取值非法（须为正数或 -1 无限）", r.System, name, key)
			}
		}
		seenFeatures := make(map[string]struct{}, len(ed.Features))
		for _, f := range ed.Features {
			if _, ok := r.FeatureDefs[f]; !ok {
				return fmt.Errorf("quota: %s 版本 %q 功能键 %q 未在 featureDefs 中定义", r.System, name, f)
			}
			if _, exists := seenFeatures[f]; exists {
				return fmt.Errorf("quota: %s 版本 %q 功能键 %q 重复", r.System, name, f)
			}
			seenFeatures[f] = struct{}{}
		}
	}

	// 资源路径正则合法性 + 方法限制 + 配额键存在性。
	for i, res := range r.Resources {
		if err := validateRegistryIdentifier("资源配额键", res.QuotaKey); err != nil {
			return fmt.Errorf("quota: %s 资源 %d %w", r.System, i, err)
		}
		if _, ok := r.QuotaDefs[res.QuotaKey]; !ok {
			return fmt.Errorf("quota: %s 资源 %d 的配额键 %q 未在 quotaDefs 中定义", r.System, i, res.QuotaKey)
		}
		if _, err := regexp.Compile(res.PathPattern); err != nil {
			return fmt.Errorf("quota: %s 资源 %d（%q）路径正则非法: %v", r.System, i, res.QuotaKey, err)
		}
		if !strings.HasPrefix(res.PathPattern, "^POST /") && !strings.HasPrefix(res.PathPattern, "^PUT /") {
			return fmt.Errorf("quota: %s 资源 %d PathPattern 只允许 POST 或 PUT 请求路径: %q", r.System, i, res.PathPattern)
		}
	}
	return nil
}

var registryIdentifierRe = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_-]*$`)

func validateRegistryIdentifier(kind, value string) error {
	if !registryIdentifierRe.MatchString(value) {
		return fmt.Errorf("%s名称 %q 非法（须以字母开头，仅含字母、数字、下划线或连字符）", kind, value)
	}
	return nil
}

// KnownQuotaKey 报告配额键是否在 quotaDefs 白名单内。
func (r *Registry) KnownQuotaKey(key string) bool {
	_, ok := r.QuotaDefs[key]
	return ok
}

// KnownFeatureKey 报告功能键是否在 featureDefs 白名单内。
func (r *Registry) KnownFeatureKey(key string) bool {
	_, ok := r.FeatureDefs[key]
	return ok
}

// Edition 返回指定版本预设；不存在时返回 (nil, false)。
func (r *Registry) Edition(name string) (*Edition, bool) {
	ed, ok := r.Editions[name]
	if !ok {
		return nil, false
	}
	return &ed, true
}

// QuotaKeys 返回按名称排序的配额键列表（展示用固定顺序）。
func (r *Registry) QuotaKeys() []string {
	return sortedKeys(r.QuotaDefs)
}

// FeatureKeys 返回按名称排序的功能键列表（展示用固定顺序）。
func (r *Registry) FeatureKeys() []string {
	return sortedKeys(r.FeatureDefs)
}

func sortedKeys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
