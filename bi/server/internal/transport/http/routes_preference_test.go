package http_test

import (
	"net/http"
	"testing"

	"bi/internal/apptest"
)

// TestPreferenceRoutes 覆盖用户个人偏好接口的四个契约面（DOC-04 §2.4）：
// 未登录 401/A0200、首次 GET 全空串、白名单 A0100（字段级）、保存回读 + 用户隔离 + upsert 幂等。
//
// 迁移后 /api/preferences 由框架内置 preference 模块提供（原 bi 自有实现已下线），
// 取值白名单与字段形状不变；用例因此仍锁定同一份契约，只是不再依赖 di.Build 与自签授权。

// preferenceKeys 是外观偏好的六个可空字段。
var preferenceKeys = []string{"palette", "radius", "font", "mode", "brand", "auto"}

// viewerRoleID 从角色列表里取内置 viewer 角色主键（避免写死种子自增 ID）。
func viewerRoleID(t *testing.T, app *apptest.App, token apptest.Token) uint {
	t.Helper()

	resp := app.Do(http.MethodGet, "/api/roles?page=1&pageSize=50", nil, token).OK(t)
	var data struct {
		List []struct {
			ID   uint   `json:"id"`
			Code string `json:"code"`
		} `json:"list"`
	}
	resp.Decode(t, &data)
	for _, role := range data.List {
		if role.Code == "viewer" {
			return role.ID
		}
	}
	t.Fatalf("内置 viewer 角色不存在: %s", resp.Data)
	return 0
}

func TestPreferenceRoutes(t *testing.T) {
	app := apptest.NewApp(t, true)
	// 偏好接口不在配额资源内，但 /api 全局门禁要求先有有效授权。
	app.IssueLicense(unlimitedQuotas(), nil)
	admin := app.Login("admin", "Admin@123")

	// 未登录 → 401 / A0200 统一包。
	resp := app.Do(http.MethodGet, "/api/preferences", nil, "")
	if resp.Status != http.StatusUnauthorized {
		t.Fatalf("未登录 GET /preferences 应 401，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "A0200")

	resp = app.Do(http.MethodPut, "/api/preferences", map[string]string{}, "")
	if resp.Status != http.StatusUnauthorized {
		t.Fatalf("未登录 PUT /preferences 应 401，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "A0200")

	// 首次 GET：从未保存过 → 全空串。
	resp = app.Do(http.MethodGet, "/api/preferences", nil, admin).OK(t)
	var data map[string]any
	resp.Decode(t, &data)
	for _, k := range preferenceKeys {
		if v, _ := data[k].(string); v != "" {
			t.Errorf("首次 GET 的 %s 应为空串，实际 %q", k, v)
		}
	}

	// 非法取值 → A0100 字段级。
	resp = app.Do(http.MethodPut, "/api/preferences", map[string]string{
		"palette": "neon", "radius": "large", "font": "sans",
		"mode": "light", "brand": "blue", "auto": "false",
	}, admin)
	if resp.Status != http.StatusBadRequest {
		t.Fatalf("非法 palette 应 400，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "A0100")
	var fieldErr struct {
		FieldErrors map[string]string `json:"fieldErrors"`
	}
	resp.Decode(t, &fieldErr)
	if fieldErr.FieldErrors["palette"] == "" {
		t.Errorf("A0100 应带 fieldErrors.palette，实际 %s", resp.Data)
	}

	// 合法保存 → 回读一致。
	want := map[string]string{
		"palette": "violet", "radius": "medium", "font": "serif",
		"mode": "dark", "brand": "orange", "auto": "false",
	}
	resp = app.Do(http.MethodPut, "/api/preferences", want, admin).OK(t)
	data = nil
	resp.Decode(t, &data)
	for k, v := range want {
		if got, _ := data[k].(string); got != v {
			t.Errorf("PUT 响应 %s = %q，期望 %q", k, got, v)
		}
	}
	resp = app.Do(http.MethodGet, "/api/preferences", nil, admin).OK(t)
	data = nil
	resp.Decode(t, &data)
	for k, v := range want {
		if got, _ := data[k].(string); got != v {
			t.Errorf("回读 %s = %q，期望 %q", k, got, v)
		}
	}

	// 用户隔离：新建账号未保存过，看到的仍是全空串。
	roleID := viewerRoleID(t, app, admin)
	resp = app.Do(http.MethodPost, "/api/users", map[string]any{
		"username": "prefuser", "password": "Pref@1234", "nickname": "偏好测试",
		"roleIds": []uint{roleID},
	}, admin)
	if resp.Status != http.StatusCreated {
		t.Fatalf("创建测试账号失败: status=%d body=%s", resp.Status, resp.Body)
	}
	prefUser := app.Login("prefuser", "Pref@1234")
	resp = app.Do(http.MethodGet, "/api/preferences", nil, prefUser).OK(t)
	data = nil
	resp.Decode(t, &data)
	if got, _ := data["palette"].(string); got != "" {
		t.Errorf("prefuser 不应看到 admin 的偏好，palette = %q", got)
	}

	// upsert 幂等：同一用户连续两次 PUT 仍只有一行。
	resp = app.Do(http.MethodPut, "/api/preferences", map[string]string{
		"palette": "teal", "radius": "large", "font": "sans",
		"mode": "light", "brand": "blue", "auto": "true",
	}, admin).OK(t)

	var n int64
	if err := app.App.DB().Table("sys_user_preference").Count(&n).Error; err != nil {
		t.Fatalf("统计偏好行数失败: %v", err)
	}
	if n != 1 {
		t.Fatalf("两次 PUT 后偏好行数 = %d，应为 1（upsert）", n)
	}
}
