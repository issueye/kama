package http_test

import (
	"net/http"
	"testing"

	"bi/internal/apptest"
)

// #84 投放页轮询接口（announcement 模块的 /api/announcements/active）：
// 未登录回统一包 A0200；screenId 非法回 A0100；参数合法时登录用户即可取（不挂权限码）。
//
// 说明：未登录的 401 断言要求先过授权门禁——/api/announcements/* 不在 License 白名单内，
// 无授权时会被门禁以 403/B0520 拦在鉴权之前，因此这里先 IssueLicense。
func TestAnnouncementActiveRoute(t *testing.T) {
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)
	admin := app.Login("admin", "Admin@123")

	// 未登录：401 A0200（鉴权先于 handler）。
	resp := app.Do(http.MethodGet, "/api/announcements/active?screenId=1", nil, "")
	if resp.Status != http.StatusUnauthorized {
		t.Fatalf("未登录 status = %d, body = %s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "A0200")

	// screenId 非法：A0100（handler 层的参数拦截，路由已注册、未落到 404）。
	resp = app.Do(http.MethodGet, "/api/announcements/active?screenId=abc", nil, admin)
	if resp.Status != http.StatusBadRequest {
		t.Fatalf("screenId 非法应 400, 实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "A0100")

	// 参数合法：登录即可读（种子里没有启用中的公告，items 为空数组而非 null）。
	resp = app.Do(http.MethodGet, "/api/announcements/active?screenId=1", nil, admin).OK(t)
	var data struct {
		Items []any `json:"items"`
	}
	resp.Decode(t, &data)
	if data.Items == nil {
		t.Errorf("items 应为数组（可为空），实际 %s", resp.Data)
	}
}
