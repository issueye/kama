package quota

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/errcode"
)

const sampleRegistry = `{
  "system": "bi",
  "systemName": "BI 大屏系统",
  "version": "1.0",
  "editions": {
    "free": {
      "name": "免费版",
      "quotas": {"screen": 5, "template": 3, "member": 3},
      "features": []
    },
    "professional": {
      "name": "专业版",
      "quotas": {"screen": 50, "template": 30, "member": 20},
      "features": ["script_engine"]
    }
  },
  "quotaDefs": {
    "screen":   {"label": "大屏数量", "unit": "个"},
    "template": {"label": "模板数量", "unit": "个"},
    "member":   {"label": "成员数量", "unit": "个"}
  },
  "featureDefs": {
    "script_engine": {"label": "脚本引擎"}
  },
  "quotaResources": [
    {"quotaKey": "screen",   "pathPattern": "^POST /api/screens$"},
    {"quotaKey": "template", "pathPattern": "^POST /api/templates$"},
    {"quotaKey": "member",   "pathPattern": "^POST /api/users$"}
  ]
}
`

func parseSample(t *testing.T) *Registry {
	t.Helper()
	r, err := ParseRegistry([]byte(sampleRegistry))
	if err != nil {
		t.Fatalf("ParseRegistry 失败: %v", err)
	}
	return r
}

func TestParseRegistry_Valid(t *testing.T) {
	r := parseSample(t)
	if r.System != "bi" || r.SystemName == "" {
		t.Fatalf("系统信息解析错误: %+v", r)
	}
	if len(r.Editions) != 2 {
		t.Fatalf("版本数错误: %d", len(r.Editions))
	}
	if len(r.Resources) != 3 {
		t.Fatalf("资源数错误: %d", len(r.Resources))
	}
	if r.KnownQuotaKey("screen") != true || r.KnownQuotaKey("nope") != false {
		t.Fatal("KnownQuotaKey 判定错误")
	}
	if r.KnownFeatureKey("script_engine") != true || r.KnownFeatureKey("nope") != false {
		t.Fatal("KnownFeatureKey 判定错误")
	}
	ed, ok := r.Edition("professional")
	if !ok || ed.Quotas["screen"] != 50 {
		t.Fatalf("Edition 预设查找错误: %+v %v", ed, ok)
	}
	if keys := r.QuotaKeys(); len(keys) != 3 || keys[0] != "member" {
		t.Fatalf("QuotaKeys 排序错误: %v", keys)
	}
}

func TestValidateRegistry_Errors(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(m map[string]any)
	}{
		{"缺 system", func(m map[string]any) { delete(m, "system") }},
		{"缺 quotaDefs", func(m map[string]any) { delete(m, "quotaDefs") }},
		{"缺 editions", func(m map[string]any) { delete(m, "editions") }},
		{"缺 featureDefs", func(m map[string]any) { delete(m, "featureDefs") }},
		{"quotaDefs 缺 label", func(m map[string]any) {
			defs := m["quotaDefs"].(map[string]any)
			defs["screen"].(map[string]any)["label"] = ""
		}},
		{"版本预设不完整", func(m map[string]any) {
			eds := m["editions"].(map[string]any)
			ed := eds["free"].(map[string]any)
			q := ed["quotas"].(map[string]any)
			delete(q, "screen")
		}},
		{"版本预设配额取值非法", func(m map[string]any) {
			eds := m["editions"].(map[string]any)
			ed := eds["free"].(map[string]any)
			ed["quotas"].(map[string]any)["screen"] = 0
		}},
		{"功能键未定义", func(m map[string]any) {
			eds := m["editions"].(map[string]any)
			eds["free"].(map[string]any)["features"] = []string{"ghost"}
		}},
		{"资源配额键未定义", func(m map[string]any) {
			res := m["quotaResources"].([]any)
			item := res[0].(map[string]any)
			item["quotaKey"] = "ghost"
		}},
		{"路径正则非法", func(m map[string]any) {
			res := m["quotaResources"].([]any)
			res[0].(map[string]any)["pathPattern"] = "([unclosed"
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var m map[string]any
			if err := json.Unmarshal([]byte(sampleRegistry), &m); err != nil {
				t.Fatal(err)
			}
			tc.mutate(m)
			raw, _ := json.Marshal(m)
			if _, err := ParseRegistry(raw); err == nil {
				t.Fatal("期望校验失败，实际通过")
			}
		})
	}
}

func TestParseRegistry_InvalidJSON(t *testing.T) {
	if _, err := ParseRegistry([]byte("{not json")); err == nil {
		t.Fatal("非法 JSON 应报错")
	}
}

func TestParseRegistry_RejectsUnknownFields(t *testing.T) {
	data := strings.Replace(sampleRegistry, `"version": "1.0",`, `"version": "1.0", "unexpected": true,`, 1)
	if _, err := ParseRegistry([]byte(data)); err == nil || !strings.Contains(err.Error(), "unknown field") {
		t.Fatalf("未知字段应被严格解析拒绝，实际: %v", err)
	}
}

func TestParseRegistry_RejectsDuplicateQuotaKey(t *testing.T) {
	data := strings.Replace(sampleRegistry, `"screen":   {"label": "大屏数量", "unit": "个"},`, `"screen":   {"label": "大屏数量", "unit": "个"}, "screen": {"label": "重复", "unit": "个"},`, 1)
	if _, err := ParseRegistry([]byte(data)); err == nil || !strings.Contains(err.Error(), "重复键") {
		t.Fatalf("重复 quota key 应被拒绝，实际: %v", err)
	}
}

func TestParseRegistry_RejectsNonCreationPathPattern(t *testing.T) {
	var m map[string]any
	if err := json.Unmarshal([]byte(sampleRegistry), &m); err != nil {
		t.Fatal(err)
	}
	resources := m["quotaResources"].([]any)
	resources[0].(map[string]any)["pathPattern"] = "^GET /api/screens$"
	data, _ := json.Marshal(m)
	if _, err := ParseRegistry(data); err == nil || !strings.Contains(err.Error(), "只允许 POST 或 PUT") {
		t.Fatalf("GET PathPattern 应被拒绝，实际: %v", err)
	}
}

func TestParseRegistry_RejectsEmptyAndNegativeQuota(t *testing.T) {
	for name, value := range map[string]int{"empty": 0, "negative": -2} {
		t.Run(name, func(t *testing.T) {
			var m map[string]any
			if err := json.Unmarshal([]byte(sampleRegistry), &m); err != nil {
				t.Fatal(err)
			}
			eds := m["editions"].(map[string]any)
			eds["free"].(map[string]any)["quotas"].(map[string]any)["screen"] = value
			data, _ := json.Marshal(m)
			if _, err := ParseRegistry(data); err == nil {
				t.Fatal("空或负配额应被拒绝")
			}
		})
	}
}

// mockChecker 记录 CheckQuota 收到的键与当前值，行为由 map 控制。
type mockChecker struct {
	calls  []string
	limits map[string]int
}

func (m *mockChecker) CheckQuota(_ context.Context, key string, current int64) error {
	m.calls = append(m.calls, key)
	if limit, ok := m.limits[key]; ok && current >= int64(limit) {
		return errcode.New(errcode.B0100, errcode.WithMsg("超出授权配额限制："+key))
	}
	return nil
}

func setup(counters map[string]func(context.Context) (int64, error)) (*gin.Engine, *mockChecker) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	reg, err := ParseRegistry([]byte(sampleRegistry))
	if err != nil {
		panic(err)
	}
	checker := &mockChecker{limits: map[string]int{"screen": 5}}
	r.Use(Middleware(checker, reg, counters))
	r.POST("/api/screens", func(c *gin.Context) { c.String(http.StatusOK, "created") })
	r.POST("/api/templates", func(c *gin.Context) { c.String(http.StatusOK, "created") })
	r.PUT("/api/screens/1", func(c *gin.Context) { c.String(http.StatusOK, "updated") })
	r.GET("/api/screens", func(c *gin.Context) { c.String(http.StatusOK, "list") })
	r.POST("/api/other", func(c *gin.Context) { c.String(http.StatusOK, "other") })
	return r, checker
}

func TestMiddleware_MatchAndCount(t *testing.T) {
	counted := 0
	counters := map[string]func(context.Context) (int64, error){
		"screen": func(ctx context.Context) (int64, error) { counted++; return 3, nil },
	}
	r, checker := setup(counters)

	w := doRequest(r, http.MethodPost, "/api/screens")
	if w.Code != http.StatusOK {
		t.Fatalf("配额充足应放行，实际 %d", w.Code)
	}
	if counted != 1 {
		t.Fatalf("计数函数应被调用 1 次，实际 %d", counted)
	}
	if len(checker.calls) != 1 || checker.calls[0] != "screen" {
		t.Fatalf("CheckQuota 调用异常: %v", checker.calls)
	}
}

func TestMiddleware_QuotaExceeded(t *testing.T) {
	counters := map[string]func(context.Context) (int64, error){
		"screen": func(ctx context.Context) (int64, error) { return 5, nil },
	}
	r, _ := setup(counters)
	w := doRequest(r, http.MethodPost, "/api/screens")
	// B0100 在共享错误码表中固定为 HTTP 500（架构文档 §9.3），与既有手动模式语义一致。
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("超限应返回 500，实际 %d，body=%s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "B0100") {
		t.Fatalf("响应应包含业务码 B0100: %s", w.Body.String())
	}
}

func TestMiddleware_PutMatches(t *testing.T) {
	// template 资源只注册了 POST 规则，PUT /api/screens/1 不应命中 screen 的 ^POST 规则。
	counters := map[string]func(context.Context) (int64, error){
		"screen": func(ctx context.Context) (int64, error) { return 999, nil },
	}
	r, checker := setup(counters)
	w := doRequest(r, http.MethodPut, "/api/screens/1")
	if w.Code != http.StatusOK {
		t.Fatalf("PUT 不匹配 POST 规则应放行，实际 %d", w.Code)
	}
	if len(checker.calls) != 0 {
		t.Fatalf("不应触发配额检查: %v", checker.calls)
	}
}

func TestMiddleware_GetNotLimited(t *testing.T) {
	counters := map[string]func(context.Context) (int64, error){
		"screen": func(ctx context.Context) (int64, error) { return 999, nil },
	}
	r, checker := setup(counters)
	w := doRequest(r, http.MethodGet, "/api/screens")
	if w.Code != http.StatusOK {
		t.Fatalf("GET 不受配额限制，实际 %d", w.Code)
	}
	if len(checker.calls) != 0 {
		t.Fatalf("GET 不应触发配额检查: %v", checker.calls)
	}
}

func TestMiddleware_UnregisteredPath(t *testing.T) {
	counters := map[string]func(context.Context) (int64, error){
		"screen": func(ctx context.Context) (int64, error) { return 999, nil },
	}
	r, checker := setup(counters)
	w := doRequest(r, http.MethodPost, "/api/other")
	if w.Code != http.StatusOK {
		t.Fatalf("未注册路径应放行，实际 %d", w.Code)
	}
	if len(checker.calls) != 0 {
		t.Fatalf("未注册路径不应触发配额检查: %v", checker.calls)
	}
}

func TestMiddleware_MissingCounterPasses(t *testing.T) {
	// 未提供 screen 计数函数：记 warning 并放行。
	r, checker := setup(map[string]func(context.Context) (int64, error){})
	w := doRequest(r, http.MethodPost, "/api/screens")
	if w.Code != http.StatusOK {
		t.Fatalf("计数函数缺失应放行，实际 %d", w.Code)
	}
	if len(checker.calls) != 0 {
		t.Fatalf("计数函数缺失不应触发配额检查: %v", checker.calls)
	}
}

func TestMiddleware_CounterErrorPasses(t *testing.T) {
	boom := errors.New("count failed")
	counters := map[string]func(context.Context) (int64, error){
		"screen": func(ctx context.Context) (int64, error) { return 0, boom },
	}
	r, checker := setup(counters)
	w := doRequest(r, http.MethodPost, "/api/screens")
	if w.Code != http.StatusOK {
		t.Fatalf("计数失败应放行，实际 %d", w.Code)
	}
	if len(checker.calls) != 0 {
		t.Fatalf("计数失败不应触发配额检查: %v", checker.calls)
	}
}

func TestMiddlewareWithOptions_DefaultPolicyFailsClosed(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	reg := parseSample(t)
	r.Use(MiddlewareWithOptions(&mockChecker{}, reg, nil, MiddlewareOptions{}))
	r.POST("/api/screens", func(c *gin.Context) { c.String(http.StatusOK, "created") })
	w := doRequest(r, http.MethodPost, "/api/screens")
	if w.Code == http.StatusOK || !strings.Contains(w.Body.String(), "B0100") {
		t.Fatalf("missing counter must fail closed by default: %d %s", w.Code, w.Body.String())
	}
}

func TestMiddlewareWithOptions_DegradedIsExplicit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	degraded := 0
	r.Use(MiddlewareWithOptions(&mockChecker{}, parseSample(t), nil, MiddlewareOptions{
		FailurePolicy: FailurePolicyDegraded,
		OnDegraded:    func(error) { degraded++ },
	}))
	r.POST("/api/screens", func(c *gin.Context) { c.String(http.StatusOK, "created") })
	w := doRequest(r, http.MethodPost, "/api/screens")
	if w.Code != http.StatusOK || w.Header().Get(DegradedHeader) != "degraded" || degraded != 1 {
		t.Fatalf("degraded mode must pass with observable status: code=%d header=%q callbacks=%d", w.Code, w.Header().Get(DegradedHeader), degraded)
	}
}

func TestMiddlewareWithOptions_CounterErrorFailsClosed(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	counters := map[string]func(context.Context) (int64, error){
		"screen": func(context.Context) (int64, error) { return 0, errors.New("count failed") },
	}
	r.Use(MiddlewareWithOptions(&mockChecker{}, parseSample(t), counters, MiddlewareOptions{}))
	r.POST("/api/screens", func(c *gin.Context) { c.String(http.StatusOK, "created") })
	if w := doRequest(r, http.MethodPost, "/api/screens"); w.Code == http.StatusOK {
		t.Fatal("counter error must fail closed by default")
	}
}

func TestMiddlewareWithOptions_NilRegistryFailsClosed(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(MiddlewareWithOptions(&mockChecker{}, nil, nil, MiddlewareOptions{}))
	r.POST("/api/screens", func(c *gin.Context) { c.String(http.StatusOK, "created") })
	w := doRequest(r, http.MethodPost, "/api/screens")
	if w.Code == http.StatusOK {
		t.Fatal("nil registry must fail closed")
	}
}

func TestMiddleware_NilRegistryPasses(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	checker := &mockChecker{}
	r.Use(Middleware(checker, nil, nil))
	r.POST("/api/screens", func(c *gin.Context) { c.String(http.StatusOK, "created") })
	w := doRequest(r, http.MethodPost, "/api/screens")
	if w.Code != http.StatusOK {
		t.Fatalf("nil 注册表应放行，实际 %d", w.Code)
	}
}

func doRequest(r *gin.Engine, method, path string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestMiddleware_MultiResourceOrder(t *testing.T) {
	counters := map[string]func(context.Context) (int64, error){
		"screen":   func(ctx context.Context) (int64, error) { return 1, nil },
		"template": func(ctx context.Context) (int64, error) { return 999, nil },
	}
	r, checker := setup(counters)
	w := doRequest(r, http.MethodPost, "/api/templates")
	if w.Code != http.StatusOK {
		t.Fatalf("template 未超限应放行，实际 %d", w.Code)
	}
	if len(checker.calls) != 1 || checker.calls[0] != "template" {
		t.Fatalf("应按路径命中对应配额键: %v", checker.calls)
	}
}
