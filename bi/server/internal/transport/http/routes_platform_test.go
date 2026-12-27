package http_test

import (
	"net/http"
	"strings"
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

// 通用设置接口禁止读写 license.* 保留键：读不回、写整请求拒绝；普通键不受影响。
func TestSettingsReservedLicenseKeys(t *testing.T) {
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)
	admin := app.Login("admin", "Admin@123")
	viewer := app.Login("viewer", "Viewer@123")

	for _, path := range []string{"/api/settings", "/api/settings/platform"} {
		resp := app.Do(http.MethodGet, path, nil, viewer).OK(t)
		if containsLicenseKey(string(resp.Body)) {
			t.Fatalf("GET %s 泄漏 license.* 键: %s", path, resp.Body)
		}
	}

	forms := []map[string]any{
		{"license.token": "forged"},
		{"settings": map[string]any{"license.publicKey": "AAAA"}},
		{"items": []any{map[string]any{"key": "license.token", "value": "forged"}}},
	}
	for i, body := range forms {
		resp := app.Do(http.MethodPut, "/api/settings", body, admin)
		if resp.Status != http.StatusBadRequest {
			t.Fatalf("形态 %d 写 license.* status = %d, body = %s", i, resp.Status, resp.Body)
		}
		resp.FailWith(t, "A0100")
	}

	// 普通平台键仍可写。
	app.Do(http.MethodPut, "/api/settings", map[string]any{"settings": map[string]any{"screen.defaultWidth": "2560"}}, admin).OK(t)
}

func containsLicenseKey(body string) bool {
	return strings.Contains(body, `"license.token"`) || strings.Contains(body, `"license.publicKey"`)
}

// 授权导入/换钥落审计：动作、操作者齐全，详情不含授权原文与公钥原文。
func TestLicenseAuditTrail(t *testing.T) {
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)

	var rows []struct {
		Username string
		Action   string
		Detail   string
	}
	if err := app.App.DB().Table("sys_audit").
		Where("action IN ?", []string{"license.import", "license.publicKeyUpdate"}).
		Order("id").Find(&rows).Error; err != nil {
		t.Fatalf("查审计失败: %v", err)
	}
	if len(rows) != 2 {
		t.Fatalf("审计行数 = %d, rows = %+v", len(rows), rows)
	}
	for _, r := range rows {
		if r.Username != "admin" {
			t.Errorf("审计操作者 = %q, 期望 admin", r.Username)
		}
		if strings.Contains(r.Detail, "KAMA-LICENSE") {
			t.Errorf("审计详情泄漏授权原文: %s", r.Detail)
		}
	}
}
