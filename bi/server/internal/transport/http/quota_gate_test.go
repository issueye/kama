package http_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"bi/internal/apptest"
	"bi/internal/static"
	"kama/backend/pkg/quota"
)

// 配额门禁回归：授权配额必须覆盖全部"创建资源"的入口。
// 历史事故：注册表只登记了 POST /api/screens，从模板新建大屏
// （POST /api/templates/:id/create-screen）绕过了大屏配额，导致
// ls 授权 2 个大屏时 bi 仍能持续新建。本文件防止此类遗漏再次发生。
//
// 分工：本文件的第一个用例锁定**注册表 → 路径**的映射（不需要应用），
// 第二个用例在完整应用上验证门禁真的拦住了这些入口（真授权 + 真计数）。

// spyChecker 记录配额中间件命中的配额键。
type spyChecker struct {
	key string
}

func (s *spyChecker) CheckQuota(_ context.Context, key string, _ int64) error {
	s.key = key
	return nil
}

// TestQuotaRegistryCoversAllCreatePaths 用真实内嵌注册表逐路径断言：
// 每个创建资源的端点都必须命中对应配额键；读操作与未注册路径不得触发检查。
func TestQuotaRegistryCoversAllCreatePaths(t *testing.T) {
	gin.SetMode(gin.TestMode)
	reg, err := quota.ParseRegistry(static.RegistryJSON())
	if err != nil {
		t.Fatalf("解析内嵌注册表失败: %v", err)
	}

	counters := map[string]func(context.Context) (int64, error){
		"screen":       func(context.Context) (int64, error) { return 0, nil },
		"template":     func(context.Context) (int64, error) { return 0, nil },
		"composite":    func(context.Context) (int64, error) { return 0, nil },
		"datasource":   func(context.Context) (int64, error) { return 0, nil },
		"dataset":      func(context.Context) (int64, error) { return 0, nil },
		"member":       func(context.Context) (int64, error) { return 0, nil },
		"announcement": func(context.Context) (int64, error) { return 0, nil },
	}
	spy := &spyChecker{}
	r := gin.New()
	r.Use(quota.Middleware(spy, reg, counters))
	r.NoRoute(func(c *gin.Context) { c.Status(http.StatusOK) })

	cases := []struct {
		name    string
		method  string
		path    string
		wantKey string
	}{
		{"直建大屏", http.MethodPost, "/api/screens", "screen"},
		{"导入大屏", http.MethodPost, "/api/screens/import", "screen"},
		{"复制大屏", http.MethodPost, "/api/screens/9/copy", "screen"},
		{"模板新建大屏", http.MethodPost, "/api/templates/2/create-screen", "screen"},
		{"直建模板", http.MethodPost, "/api/templates", "template"},
		{"大屏存为模板", http.MethodPost, "/api/templates/from-screen/3", "template"},
		{"直建组合", http.MethodPost, "/api/composites", "composite"},
		{"组件存为组合", http.MethodPost, "/api/composites/from-widgets", "composite"},
		{"直建数据源", http.MethodPost, "/api/datasources", "datasource"},
		{"直建数据集", http.MethodPost, "/api/datasets", "dataset"},
		{"新建成员", http.MethodPost, "/api/users", "member"},
		{"新建公告", http.MethodPost, "/api/announcements", "announcement"},
		{"读列表不受限", http.MethodGet, "/api/screens", ""},
		{"执行查询不受限", http.MethodPost, "/api/datasets/5/execute", ""},
		{"连通性测试不受限", http.MethodPost, "/api/datasources/test", ""},
		{"更新不受限", http.MethodPut, "/api/screens/9", ""},
		{"登录不受限", http.MethodPost, "/api/auth/login", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			spy.key = ""
			req := httptest.NewRequest(tc.method, tc.path, nil)
			r.ServeHTTP(httptest.NewRecorder(), req)
			if spy.key != tc.wantKey {
				t.Errorf("%s %s 命中配额键 = %q, 期望 %q", tc.method, tc.path, spy.key, tc.wantKey)
			}
		})
	}
}

// TestQuotaGateBlocksAllScreenCreateFlows 完整应用 e2e：授权 screen=2，
// 种子演示大屏占 1 个配额，创建第 2 个后全部大屏创建入口（直建/复制/导入/模板新建）
// 都必须被拦截，读操作不受影响。
//
// 与旧用例的差异：授权不再靠自签 + di.Build 手工导入，而是 apptest.IssueLicense
// （PUT 公钥 + POST 导入，走真实接口），门禁本身仍由 platform 模块的 APIGuard 提供。
func TestQuotaGateBlocksAllScreenCreateFlows(t *testing.T) {
	app := apptest.NewApp(t, true)

	// screen=2（种子演示大屏占 1），其余配额不限。
	app.IssueLicense(map[string]int{
		"screen": 2, "template": -1, "composite": -1,
		"datasource": -1, "dataset": -1, "member": -1, "announcement": -1,
	}, nil)
	admin := app.Login("admin", "Admin@123")

	// 模板与演示大屏主键从列表取，避免写死种子自增 ID。
	templates := app.Do(http.MethodGet, "/api/templates?page=1&pageSize=1", nil, admin).OK(t)
	var tplList struct {
		List []struct {
			ID uint `json:"id"`
		} `json:"list"`
	}
	templates.Decode(t, &tplList)
	if len(tplList.List) == 0 {
		t.Fatal("种子模板为空，无法验证「从模板新建大屏」入口")
	}
	templateID := tplList.List[0].ID

	screens := app.Do(http.MethodGet, "/api/screens?page=1&pageSize=1", nil, admin).OK(t)
	var screenList struct {
		List []struct {
			ID uint `json:"id"`
		} `json:"list"`
	}
	screens.Decode(t, &screenList)
	if len(screenList.List) == 0 {
		t.Fatal("种子演示大屏为空，无法验证复制入口")
	}
	screenID := screenList.List[0].ID

	createScreen := func(name string) apptest.Response {
		return app.Do(http.MethodPost, "/api/screens",
			map[string]any{"name": name, "width": 1920, "height": 1080}, admin)
	}

	// 第 1 次直建：1(演示) + 1 = 2，恰好在配额内。
	resp := createScreen("深色运营监控-新建")
	if resp.Status != http.StatusCreated {
		t.Fatalf("配额内创建大屏失败(期望 201): status=%d body=%s", resp.Status, resp.Body)
	}

	// 直建第 2 个：超出 screen=2，必须 403 B0540。
	resp = createScreen("超出配额的大屏")
	if resp.Status != http.StatusForbidden {
		t.Errorf("直建大屏超限未被拦截: status=%d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0540")

	// 从模板新建大屏（用户实际踩中的绕过路径）：必须 403。
	resp = app.Do(http.MethodPost, "/api/templates/"+itoa(templateID)+"/create-screen",
		map[string]string{"name": "深色销售驾驶舱-新建"}, admin)
	if resp.Status != http.StatusForbidden {
		t.Errorf("模板新建大屏超限未被拦截: status=%d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0540")

	// 复制大屏：必须 403。
	resp = app.Do(http.MethodPost, "/api/screens/"+itoa(screenID)+"/copy", nil, admin)
	if resp.Status != http.StatusForbidden {
		t.Errorf("复制大屏超限未被拦截: status=%d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0540")

	// 导入大屏：必须 403。
	resp = app.Do(http.MethodPost, "/api/screens/import",
		map[string]any{"version": "1.0", "screen": map[string]any{"name": "导入的大屏"}}, admin)
	if resp.Status != http.StatusForbidden {
		t.Errorf("导入大屏超限未被拦截: status=%d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0540")

	// 配额外的资源不受影响：模板配额 -1，可正常新建。
	resp = app.Do(http.MethodPost, "/api/templates", map[string]any{"name": "备用模板"}, admin)
	if resp.Status != http.StatusCreated {
		t.Errorf("配额外的模板创建被误拦: status=%d body=%s", resp.Status, resp.Body)
	}

	// 读操作不受配额限制。
	resp = app.Do(http.MethodGet, "/api/screens?page=1&pageSize=10", nil, admin)
	if resp.Status != http.StatusOK {
		t.Errorf("配额满后大屏列表被误拦: status=%d body=%s", resp.Status, resp.Body)
	}
}

// TestQuotaGateUnauthenticatedProbeNoQuotaInfo 未登录探测不得拿到配额信息：
// 配额已满时，未登录/无效令牌请求创建接口只回鉴权错误（401/A0211），
// 不回 B0540、不含配额上限/用量；登录后同一请求才回 B0540。
func TestQuotaGateUnauthenticatedProbeNoQuotaInfo(t *testing.T) {
	app := apptest.NewApp(t, true)
	// screen=1，种子演示大屏已占满。
	app.IssueLicense(map[string]int{"screen": 1}, nil)

	for _, tc := range []struct {
		name       string
		token      apptest.Token
		wantStatus int
	}{
		{"未登录", "", http.StatusUnauthorized},
		// 无效令牌由鉴权中间件统一回 400 A0211（令牌无效），同样不含配额信息。
		{"无效令牌", "not-a-real-token", http.StatusBadRequest},
	} {
		resp := app.Do(http.MethodPost, "/api/screens",
			map[string]any{"name": "探测", "width": 1920, "height": 1080}, tc.token)
		if resp.Status != tc.wantStatus {
			t.Errorf("%s探测 status=%d，期望 %d，body=%s", tc.name, resp.Status, tc.wantStatus, resp.Body)
		}
		if resp.Code == "B0540" {
			t.Errorf("%s探测泄露配额错误码: %s", tc.name, resp.Body)
		}
		for _, leak := range []string{"配额", "上限", "B0540"} {
			if strings.Contains(resp.Body, leak) {
				t.Errorf("%s探测响应含配额信息 %q: %s", tc.name, leak, resp.Body)
			}
		}
	}

	// 登录后配额门禁照常执行：已满回 B0540。
	admin := app.Login("admin", "Admin@123")
	resp := app.Do(http.MethodPost, "/api/screens",
		map[string]any{"name": "超限", "width": 1920, "height": 1080}, admin)
	if resp.Status != http.StatusForbidden {
		t.Fatalf("登录后超限 status=%d，期望 403，body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0540")
}
