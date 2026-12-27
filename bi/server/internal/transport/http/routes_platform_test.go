package http_test

import (
	"net/http"
	"testing"

	"bi/internal/apptest"
)

// 授权信任根写端点（导入/换钥）须 system:platform:update：低权限账号 403，
// 管理员可达；读取仍只需登录。无授权时门禁白名单放行，perm 在鉴权后拦截。
func TestLicenseWriteEndpointsRequirePermission(t *testing.T) {
	app := apptest.NewApp(t, true)
	viewer := app.Login("viewer", "Viewer@123")
	dev := app.Login("dev", "Dev@123")
	admin := app.Login("admin", "Admin@123")

	for name, tok := range map[string]apptest.Token{"viewer": viewer, "dev": dev} {
		resp := app.Do(http.MethodPost, "/api/license/import", map[string]any{"token": "x"}, tok)
		if resp.Status != http.StatusForbidden {
			t.Fatalf("%s 导入授权 status = %d, body = %s", name, resp.Status, resp.Body)
		}
		resp.FailWith(t, "A0301")
		resp = app.Do(http.MethodPut, "/api/license/public-key", map[string]any{"publicKey": "AAAA"}, tok)
		if resp.Status != http.StatusForbidden {
			t.Fatalf("%s 更新公钥 status = %d, body = %s", name, resp.Status, resp.Body)
		}
		resp.FailWith(t, "A0301")
		// 读取只需登录。
		app.Do(http.MethodGet, "/api/license", nil, tok).OK(t)
	}

	// 管理员可达 handler（非法 token/公钥回业务错误而非 403）。
	resp := app.Do(http.MethodPost, "/api/license/import", map[string]any{"token": "x"}, admin)
	if resp.Status == http.StatusForbidden {
		t.Fatalf("admin 导入授权不应 403, body = %s", resp.Body)
	}
	resp = app.Do(http.MethodPut, "/api/license/public-key", map[string]any{"publicKey": "AAAA"}, admin)
	if resp.Status == http.StatusForbidden {
		t.Fatalf("admin 更新公钥不应 403, body = %s", resp.Body)
	}
}
