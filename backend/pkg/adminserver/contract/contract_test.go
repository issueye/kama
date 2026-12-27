package contract_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/contract"
)

func TestMain(m *testing.M) {
	gin.SetMode(gin.TestMode)
	os.Exit(m.Run())
}

// writeFixture 写一个临时前端源码文件用于解析测试。
func writeFixture(t *testing.T, name, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatalf("写入测试夹具失败: %v", err)
	}
	return path
}

func TestFrontendAPIPaths(t *testing.T) {
	// 用双引号拼接构造夹具：Go 原始字符串（反引号）无法包含模板串自身的反引号
	fixture := "" +
		"export function getProfile() {\n" +
		"  return request<UserInfo>({ url: '/auth/me', method: 'GET' });\n" +
		"}\n" +
		"export function updateProfile(id) {\n" +
		"  return request<void>({ url: \"/auth/profile\", method: 'PUT' });\n" +
		"}\n" +
		"export function assignRoles(id) {\n" +
		"  return request<void>({ url: `/users/${id}/roles`, method: 'PUT' });\n" +
		"}\n" +
		"export function listAudit() {\n" +
		"  return request<void>({ url: '/audit?page=1#top', method: 'GET' });\n" +
		"}\n"

	api := writeFixture(t, "auth.ts", fixture)

	paths, err := contract.FrontendAPIPaths(filepath.Dir(api))
	if err != nil {
		t.Fatalf("解析前端路径失败: %v", err)
	}
	want := map[string]bool{"/auth/me": true, "/auth/profile": true, "/users/:param/roles": true, "/audit": true}
	if len(paths) != len(want) {
		t.Fatalf("路径数量不符，实际 %v", paths)
	}
	for _, path := range paths {
		if !want[path] {
			t.Fatalf("出现未预期的归一化路径: %s（全部：%v）", path, paths)
		}
	}
}

func TestFrontendPermCodes(t *testing.T) {
	file := writeFixture(t, "permission.ts", `
export const PERM = {
  DASHBOARD: 'dashboard',
  USER_READ: "system:user:list", // 行尾注释不影响解析
  CONCATENATED: 'system:user:' + SUFFIX,
} as const;
`)

	codes, err := contract.FrontendPermCodes(file)
	if err != nil {
		t.Fatalf("解析权限码失败: %v", err)
	}
	// 拼接写法不是字面量，按约定不纳入校验（避免误报），因此只应解析出前两条
	if len(codes) != 2 || codes[0] != "dashboard" || codes[1] != "system:user:list" {
		t.Fatalf("权限码解析不符，实际 %v", codes)
	}
}

func TestNormalizePath(t *testing.T) {
	cases := map[string]string{
		"/users/:id/roles":   "/users/:param/roles",
		"/users/${id}/roles": "/users/:param/roles",
		"/audit?page=2":      "/audit",
		"/setup/db/":         "/setup/db",
		"":                   "",
	}
	for input, want := range cases {
		if got := contract.NormalizePath(input); got != want {
			t.Fatalf("NormalizePath(%q) = %q，期望 %q", input, got, want)
		}
	}
}

func TestMissingRoutesAndPermCodes(t *testing.T) {
	engine := gin.New()
	engine.GET("/api/users", func(c *gin.Context) {})
	engine.PUT("/api/users/:id/roles", func(c *gin.Context) {})

	// 前端写的是相对 API 基础路径的片段，需补 "/api" 前缀后再比对
	missingRoutes := contract.MissingRoutes(engine, "/api", []string{
		"/users",
		"/users/${id}/roles",
		"/setup/init",
	})
	if len(missingRoutes) != 1 || missingRoutes[0] != "/setup/init" {
		t.Fatalf("缺失路由判定不符: %v", missingRoutes)
	}

	// 不带前缀时按原样比对，便于复用到非 /api 前缀的服务
	if got := contract.MissingRoutes(engine, "", []string{"/api/users"}); len(got) != 0 {
		t.Fatalf("空前缀应按原样比对: %v", got)
	}

	missingCodes := contract.MissingPermCodes(
		[]string{"dashboard", "system:user:list"},
		[]string{"dashboard", "system:user:read", "system:role:read"},
	)
	if len(missingCodes) != 2 || missingCodes[0] != "system:role:read" || missingCodes[1] != "system:user:read" {
		t.Fatalf("缺失权限码判定不符: %v", missingCodes)
	}

	if got := contract.MissingPermCodes([]string{"dashboard"}, []string{"dashboard"}); len(got) != 0 {
		t.Fatalf("全部命中时不应报缺失: %v", got)
	}
}
