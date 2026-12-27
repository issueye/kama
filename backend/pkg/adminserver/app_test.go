package adminserver_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/dashboard"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/response"
	"github.com/samber/do"
	"gorm.io/gorm"
)

func init() {
	gin.SetMode(gin.TestMode)
}

// testDashboardModule 是仅用于测试的工作台贡献模块：验证内核把业务模块的统计与列表合并进响应。
type testDashboardModule struct{}

func (testDashboardModule) Name() string                            { return "test-dashboard" }
func (testDashboardModule) Models() []any                           { return nil }
func (testDashboardModule) RegisterDI(*do.Injector, *gorm.DB) error { return nil }
func (testDashboardModule) RegisterRoutes(*gin.RouterGroup, *gin.RouterGroup, *do.Injector, adminserver.PermChecker) {
}
func (testDashboardModule) Seeds(*gorm.DB) error { return nil }

func (testDashboardModule) Contribution(_ context.Context, _ int) (dashboard.Section, error) {
	return dashboard.Section{
		// users 故意与框架统计冲突，用于验证「框架字段优先」
		Stats:  map[string]int64{"announcements": 3, "published": 1, "users": 999},
		Fields: map[string]any{"recentAnnounces": []map[string]any{{"id": 1, "title": "测试公告"}}},
	}, nil
}

func performRequest(r *gin.Engine, method, path string, body any, token string) *httptest.ResponseRecorder {
	var reqBody []byte
	if body != nil {
		reqBody, _ = json.Marshal(body)
	}
	req, _ := http.NewRequest(method, path, bytes.NewReader(reqBody))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func parseResponseBody(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	var resp map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("parse response json failed: %v, raw: %s", err, w.Body.String())
	}
	return resp
}

func TestApplicationBootstrapLifecycle(t *testing.T) {
	tmpDir := t.TempDir()
	configPath := filepath.Join(tmpDir, "config.yaml")

	// 初始配置文件，留空 database.driver 触发引导模式 (Bootstrap Mode)
	initYAML := `
server:
  host: 127.0.0.1
  port: 7800
  mode: test
  autoRestart: false
database:
  driver: ""
  dsn: ""
auth:
  jwtSecret: "test-super-secret-key-32-bytes-long"
  issuer: "testapp"
`
	if err := os.WriteFile(configPath, []byte(initYAML), 0o600); err != nil {
		t.Fatalf("write config file failed: %v", err)
	}

	app := adminserver.New(adminserver.Options{
		AppName:      "testapp",
		EnvPrefix:    "TESTAPP",
		DefaultTitle: "Test App Title",
		ConfigPath:   configPath,
		AutoRestart:  false,
	})
	app.RegisterModule(testDashboardModule{})

	if err := app.Build(); err != nil {
		t.Fatalf("app.Build() failed: %v", err)
	}

	engine := app.Engine()
	if engine == nil {
		t.Fatalf("app.Engine() is nil")
	}

	// 1. 测试 Healthz
	wHealth := performRequest(engine, http.MethodGet, "/healthz", nil, "")
	if wHealth.Code != http.StatusOK {
		t.Fatalf("expected 200 for healthz, got %d", wHealth.Code)
	}

	// 2. 测试 GET /api/setup/status
	wStatus := performRequest(engine, http.MethodGet, "/api/setup/status", nil, "")
	if wStatus.Code != http.StatusOK {
		t.Fatalf("expected 200 for /api/setup/status, got %d: %s", wStatus.Code, wStatus.Body.String())
	}
	respStatus := parseResponseBody(t, wStatus)
	dataStatus := respStatus["data"].(map[string]any)
	if dataStatus["initialized"] != false || dataStatus["dbConfigured"] != false {
		t.Fatalf("expected bootstrap status {initialized: false, dbConfigured: false}, got %+v", dataStatus)
	}

	// 3. 测试 POST /api/setup/db-test
	wDbTest := performRequest(engine, http.MethodPost, "/api/setup/db-test", map[string]any{
		"driver": "sqlite",
		"path":   ":memory:",
	}, "")
	if wDbTest.Code != http.StatusOK {
		t.Fatalf("expected 200 for db-test, got %d: %s", wDbTest.Code, wDbTest.Body.String())
	}
	respDbTest := parseResponseBody(t, wDbTest)
	dataDbTest := respDbTest["data"].(map[string]any)
	if dataDbTest["ok"] != true {
		t.Fatalf("expected db-test ok=true, got %+v", dataDbTest)
	}

	// 4. 测试 POST /api/setup/db (保存配置覆盖文件)
	wSaveDb := performRequest(engine, http.MethodPost, "/api/setup/db", map[string]any{
		"driver": "sqlite",
		"path":   filepath.Join(tmpDir, "db.sqlite"),
	}, "")
	if wSaveDb.Code != http.StatusOK {
		t.Fatalf("expected 200 for save-db, got %d: %s", wSaveDb.Code, wSaveDb.Body.String())
	}
	respSaveDb := parseResponseBody(t, wSaveDb)
	dataSaveDb := respSaveDb["data"].(map[string]any)
	if dataSaveDb["saved"] != true {
		t.Fatalf("expected saved=true, got %+v", dataSaveDb)
	}

	// 5. 测试 POST /api/setup (初始化管理员账号)
	wInit := performRequest(engine, http.MethodPost, "/api/setup", map[string]any{
		"username": "admin",
		"password": "Admin@123",
		"nickname": "超级管理员",
	}, "")
	if wInit.Code != http.StatusCreated {
		t.Fatalf("expected 201 for setup init, got %d: %s", wInit.Code, wInit.Body.String())
	}
	respInit := parseResponseBody(t, wInit)
	dataInit := respInit["data"].(map[string]any)
	if dataInit["username"] != "admin" {
		t.Fatalf("expected admin username, got %v", dataInit["username"])
	}

	// 6. 再次测试 POST /api/setup，应被 B0530 拦截（禁止重复初始化）
	wInitDup := performRequest(engine, http.MethodPost, "/api/setup", map[string]any{
		"username": "admin2",
		"password": "Admin@123",
	}, "")
	if wInitDup.Code != http.StatusConflict {
		t.Fatalf("expected 409 B0530 on repeated setup init, got %d: %s", wInitDup.Code, wInitDup.Body.String())
	}

	// 7. 测试 POST /api/auth/login 登录
	wLogin := performRequest(engine, http.MethodPost, "/api/auth/login", map[string]any{
		"username": "admin",
		"password": "Admin@123",
	}, "")
	if wLogin.Code != http.StatusOK {
		t.Fatalf("expected 200 for login, got %d: %s", wLogin.Code, wLogin.Body.String())
	}
	respLogin := parseResponseBody(t, wLogin)
	dataLogin := respLogin["data"].(map[string]any)
	accessToken, ok1 := dataLogin["accessToken"].(string)
	refreshToken, ok2 := dataLogin["refreshToken"].(string)
	if !ok1 || !ok2 || accessToken == "" || refreshToken == "" {
		t.Fatalf("expected accessToken and refreshToken in login response, got %+v", dataLogin)
	}

	// 8. 测试 GET /api/auth/me 获取当前登录信息与权限
	wMe := performRequest(engine, http.MethodGet, "/api/auth/me", nil, accessToken)
	if wMe.Code != http.StatusOK {
		t.Fatalf("expected 200 for /auth/me, got %d: %s", wMe.Code, wMe.Body.String())
	}
	respMe := parseResponseBody(t, wMe)
	dataMe := respMe["data"].(map[string]any)
	if dataMe["username"] != "admin" {
		t.Fatalf("expected username admin, got %v", dataMe["username"])
	}
	perms := dataMe["permissions"].([]any)
	if len(perms) != 1 || perms[0] != "*" {
		t.Fatalf("expected admin to have [*] wildcard permission, got %v", perms)
	}

	// 9. 测试 GET /api/auth/menus
	wMenus := performRequest(engine, http.MethodGet, "/api/auth/menus", nil, accessToken)
	if wMenus.Code != http.StatusOK {
		t.Fatalf("expected 200 for /auth/menus, got %d: %s", wMenus.Code, wMenus.Body.String())
	}

	// 10. 测试 POST /api/auth/refresh 无感刷新
	wRefresh := performRequest(engine, http.MethodPost, "/api/auth/refresh", map[string]any{
		"refreshToken": refreshToken,
	}, "")
	if wRefresh.Code != http.StatusOK {
		t.Fatalf("expected 200 for refresh, got %d: %s", wRefresh.Code, wRefresh.Body.String())
	}

	// 11. 测试 GET /api/dashboard 工作台概览（框架统计 + 框架最近动态 + 业务模块贡献合并）
	wDash := performRequest(engine, http.MethodGet, "/api/dashboard", nil, accessToken)
	if wDash.Code != http.StatusOK {
		t.Fatalf("expected 200 for dashboard, got %d: %s", wDash.Code, wDash.Body.String())
	}
	dashData, ok := parseResponseBody(t, wDash)["data"].(map[string]any)
	if !ok {
		t.Fatalf("dashboard response has no data object: %s", wDash.Body.String())
	}
	stats, ok := dashData["stats"].(map[string]any)
	if !ok {
		t.Fatalf("dashboard response has no stats: %s", wDash.Body.String())
	}
	for _, key := range []string{"users", "roles", "audit", "loginToday"} {
		if _, exists := stats[key]; !exists {
			t.Fatalf("framework stat %s missing: %v", key, stats)
		}
	}
	if _, exists := dashData["recentAudit"]; !exists {
		t.Fatalf("framework field recentAudit missing: %v", dashData)
	}
	// 业务模块贡献（testDashboardModule）应被合并
	if stats["announcements"] != float64(3) || stats["published"] != float64(1) {
		t.Fatalf("business stats not merged: %v", stats)
	}
	if stats["users"] == float64(999) {
		t.Fatalf("business contribution must not override framework stats: %v", stats)
	}
	recentAnnounces, ok := dashData["recentAnnounces"].([]any)
	if !ok || len(recentAnnounces) != 1 {
		t.Fatalf("business field recentAnnounces not merged: %v", dashData["recentAnnounces"])
	}

	// 12. 测试 系统设置 GET & PUT /api/settings
	wSettingsGet := performRequest(engine, http.MethodGet, "/api/settings", nil, accessToken)
	if wSettingsGet.Code != http.StatusOK {
		t.Fatalf("expected 200 for settings get, got %d: %s", wSettingsGet.Code, wSettingsGet.Body.String())
	}
	wSettingsPut := performRequest(engine, http.MethodPut, "/api/settings", map[string]any{
		"siteName":    "Updated Site Name",
		"description": "Updated Description",
	}, accessToken)
	if wSettingsPut.Code != http.StatusOK {
		t.Fatalf("expected 200 for settings put, got %d: %s", wSettingsPut.Code, wSettingsPut.Body.String())
	}

	// 13. 测试 用户偏好 GET & PUT /api/preferences
	wPrefPut := performRequest(engine, http.MethodPut, "/api/preferences", map[string]any{
		"palette": "teal",
		"radius":  "large",
		"mode":    "dark",
	}, accessToken)
	if wPrefPut.Code != http.StatusOK {
		t.Fatalf("expected 200 for preferences put, got %d: %s", wPrefPut.Code, wPrefPut.Body.String())
	}
	wPrefGet := performRequest(engine, http.MethodGet, "/api/preferences", nil, accessToken)
	if wPrefGet.Code != http.StatusOK {
		t.Fatalf("expected 200 for preferences get, got %d: %s", wPrefGet.Code, wPrefGet.Body.String())
	}
	respPref := parseResponseBody(t, wPrefGet)
	dataPref := respPref["data"].(map[string]any)
	if dataPref["palette"] != "teal" || dataPref["mode"] != "dark" {
		t.Fatalf("preferences not updated properly: %+v", dataPref)
	}

	// 14. 测试 审计日志 GET /api/audit
	wAudit := performRequest(engine, http.MethodGet, "/api/audit", nil, accessToken)
	if wAudit.Code != http.StatusOK {
		t.Fatalf("expected 200 for audit, got %d: %s", wAudit.Code, wAudit.Body.String())
	}
	respAudit := parseResponseBody(t, wAudit)
	dataAudit := respAudit["data"].(map[string]any)
	auditList := dataAudit["list"].([]any)
	if len(auditList) == 0 {
		t.Fatalf("expected audit records after setup, login and updates")
	}

	// 15. 测试 用户管理 GET /api/users
	wUsers := performRequest(engine, http.MethodGet, "/api/users", nil, accessToken)
	if wUsers.Code != http.StatusOK {
		t.Fatalf("expected 200 for users, got %d: %s", wUsers.Code, wUsers.Body.String())
	}

	// 16. 测试 角色管理 GET /api/roles 和 GET /api/roles/options
	wRoles := performRequest(engine, http.MethodGet, "/api/roles", nil, accessToken)
	if wRoles.Code != http.StatusOK {
		t.Fatalf("expected 200 for roles, got %d: %s", wRoles.Code, wRoles.Body.String())
	}
	wRoleOptions := performRequest(engine, http.MethodGet, "/api/roles/options", nil, accessToken)
	if wRoleOptions.Code != http.StatusOK {
		t.Fatalf("expected 200 for role options, got %d: %s", wRoleOptions.Code, wRoleOptions.Body.String())
	}

	// 17. 测试 权限树 GET /api/permissions/tree
	wPermTree := performRequest(engine, http.MethodGet, "/api/permissions/tree", nil, accessToken)
	if wPermTree.Code != http.StatusOK {
		t.Fatalf("expected 200 for perm tree, got %d: %s", wPermTree.Code, wPermTree.Body.String())
	}

	// 18. 测试 特性开关与框架内置功能联动
	// 18.1 GET /api/features
	wFeats := performRequest(engine, http.MethodGet, "/api/features", nil, accessToken)
	if wFeats.Code != http.StatusOK {
		t.Fatalf("expected 200 for /api/features, got %d: %s", wFeats.Code, wFeats.Body.String())
	}
	respFeats := parseResponseBody(t, wFeats)
	dataFeats := respFeats["data"].(map[string]any)
	if dataFeats["audit_enabled"] != true || dataFeats["allow_self_password"] != true {
		t.Fatalf("unexpected features state: %+v", dataFeats)
	}

	// 18.2 测试 禁用 allow_self_password 拦截改密
	wDisPwd := performRequest(engine, http.MethodPut, "/api/settings", map[string]any{
		"feature.allow_self_password": "false",
	}, accessToken)
	if wDisPwd.Code != http.StatusOK {
		t.Fatalf("expected 200 for disabling allow_self_password, got %d", wDisPwd.Code)
	}

	wPwdBlocked := performRequest(engine, http.MethodPut, "/api/auth/password", map[string]any{
		"oldPassword": "Admin@123",
		"newPassword": "NewAdmin@123",
	}, accessToken)
	if wPwdBlocked.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden for ChangePassword when allow_self_password is false, got %d: %s", wPwdBlocked.Code, wPwdBlocked.Body.String())
	}

	// 恢复 allow_self_password 并开启 strict_password_policy
	_ = performRequest(engine, http.MethodPut, "/api/settings", map[string]any{
		"feature.allow_self_password":    "true",
		"feature.strict_password_policy": "true",
	}, accessToken)

	// 18.3 测试 strict_password_policy 强密码校验拦截（无特殊字符）
	wStrictFail := performRequest(engine, http.MethodPut, "/api/auth/password", map[string]any{
		"oldPassword": "Admin@123",
		"newPassword": "SimplePassword123",
	}, accessToken)
	if wStrictFail.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 Bad Request for password lacking special char under strict policy, got %d: %s", wStrictFail.Code, wStrictFail.Body.String())
	}

	// 强密码校验成功
	wStrictPass := performRequest(engine, http.MethodPut, "/api/auth/password", map[string]any{
		"oldPassword": "Admin@123",
		"newPassword": "StrictPass@123",
	}, accessToken)
	if wStrictPass.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for valid strict password, got %d: %s", wStrictPass.Code, wStrictPass.Body.String())
	}

	// 18.4 测试 关闭 audit_enabled 自动跳过落库
	_ = performRequest(engine, http.MethodPut, "/api/settings", map[string]any{
		"feature.audit_enabled": "false",
	}, accessToken)

	// 读取当前审计条数
	wAuditBefore := performRequest(engine, http.MethodGet, "/api/audit", nil, accessToken)
	respAuditBefore := parseResponseBody(t, wAuditBefore)
	countBefore := int(respAuditBefore["data"].(map[string]any)["total"].(float64))

	// 触发写操作（如更新偏好）
	_ = performRequest(engine, http.MethodPut, "/api/preferences", map[string]any{
		"palette": "purple",
	}, accessToken)

	// 再次读取审计条数，应当保持不变
	wAuditAfter := performRequest(engine, http.MethodGet, "/api/audit", nil, accessToken)
	respAuditAfter := parseResponseBody(t, wAuditAfter)
	countAfter := int(respAuditAfter["data"].(map[string]any)["total"].(float64))
	if countAfter != countBefore {
		t.Fatalf("expected audit count unchanged when audit_enabled is false, before: %d, after: %d", countBefore, countAfter)
	}
}

// 示例自定义业务模块
type DummyArticle struct {
	entity.BaseModel
	Title   string `gorm:"size:128" json:"title"`
	Content string `gorm:"type:text" json:"content"`
}

func (DummyArticle) TableName() string { return "biz_article" }

type CustomBizModule struct{}

func (m *CustomBizModule) Name() string { return "article" }
func (m *CustomBizModule) Models() []any {
	return []any{&DummyArticle{}}
}
func (m *CustomBizModule) RegisterDI(i *do.Injector, db *gorm.DB) error {
	return nil
}
func (m *CustomBizModule) RegisterRoutes(public *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	public.GET("/articles/public", func(c *gin.Context) {
		response.OK(c, []string{"article1", "article2"})
	})
	protected.POST("/articles", perm("article:create"), func(c *gin.Context) {
		response.Created(c, map[string]string{"created": "article"})
	})
}
func (m *CustomBizModule) Seeds(db *gorm.DB) error {
	return nil
}

func TestCustomModuleRegistration(t *testing.T) {
	app := adminserver.New(adminserver.Options{
		AppName:      "customtest",
		DefaultTitle: "Custom Test App",
	})
	app.RegisterModule(&CustomBizModule{})

	if err := app.Build(); err != nil {
		t.Fatalf("app.Build() with custom module failed: %v", err)
	}
	engine := app.Engine()

	// 1. 公开路由访问
	wPub := performRequest(engine, http.MethodGet, "/api/articles/public", nil, "")
	if wPub.Code != http.StatusOK {
		t.Fatalf("expected 200 for custom public route, got %d", wPub.Code)
	}

	// 2. 受保护路由需鉴权，缺失 token 应 401
	wProt := performRequest(engine, http.MethodPost, "/api/articles", nil, "")
	if wProt.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for custom protected route without token, got %d", wProt.Code)
	}
}

// noRouteModule 是测试用的 NoRouteModule 实现：接管未匹配路由并回显路径。
type noRouteModule struct{ name string }

func (m *noRouteModule) Name() string {
	if m.name == "" {
		return "no-route"
	}
	return m.name
}
func (m *noRouteModule) Models() []any { return nil }
func (m *noRouteModule) RegisterDI(*do.Injector, *gorm.DB) error {
	return nil
}
func (m *noRouteModule) RegisterRoutes(*gin.RouterGroup, *gin.RouterGroup, *do.Injector, adminserver.PermChecker) {
}
func (m *noRouteModule) Seeds(*gorm.DB) error { return nil }
func (m *noRouteModule) RegisterNoRoute(r *gin.Engine, _ *do.Injector) {
	r.NoRoute(func(c *gin.Context) {
		c.String(http.StatusOK, "taken-over:%s", c.Request.URL.Path)
	})
}

// TestNoRouteModuleTakesOver 验证：实现 NoRouteModule 的模块接管未匹配路由，
// 框架不再挂默认 404/SPA 兜底（重复实现属装配错误）。
func TestNoRouteModuleTakesOver(t *testing.T) {
	app := adminserver.New(adminserver.Options{AppName: "nrtest", DefaultTitle: "NoRoute Test"})
	app.RegisterModule(&noRouteModule{})
	if err := app.Build(); err != nil {
		t.Fatalf("app.Build() with NoRouteModule failed: %v", err)
	}
	w := performRequest(app.Engine(), http.MethodGet, "/whatever/unknown", nil, "")
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "taken-over:/whatever/unknown") {
		t.Fatalf("expected NoRouteModule to take over, got %d %s", w.Code, w.Body.String())
	}
}

// TestNoRouteModuleMultipleOwnersRejected 验证：超过一个模块实现 NoRouteModule 时 Build 报错。
func TestNoRouteModuleMultipleOwnersRejected(t *testing.T) {
	app := adminserver.New(adminserver.Options{AppName: "nr2test", DefaultTitle: "NoRoute Test 2"})
	app.RegisterModule(&noRouteModule{name: "nr-a"})
	app.RegisterModule(&noRouteModule{name: "nr-b"})
	if err := app.Build(); err == nil {
		t.Fatal("expected Build error when multiple modules implement NoRouteModule")
	}
}
