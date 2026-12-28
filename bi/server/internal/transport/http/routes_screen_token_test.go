package http_test

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"bi/internal/apptest"
	"bi/internal/model/entity"
)

// 投放令牌重置/撤销端点（#108/#109，P1-5）：须 bi:screen:publish（低权限 403），
// 重置后旧令牌投放 403、新令牌可用，撤销后 403，审计落库且不含令牌明文；
// 列表/详情不回明文令牌。
func TestPublishTokenResetRevokeEndpoints(t *testing.T) {
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)
	admin := app.Login("admin", "Admin@123")
	viewer := app.Login("viewer", "Viewer@123")

	var screen entity.BiScreen
	if err := app.App.DB().Where("code = ?", "demo-overview").First(&screen).Error; err != nil {
		t.Fatalf("读取演示大屏失败: %v", err)
	}
	oldToken := screen.PublishToken
	base := "/api/screens/" + strconv.FormatUint(uint64(screen.ID), 10) + "/publish-token"

	// 低权限（viewer 无 bi:screen:publish）重置/撤销均 403。
	for _, action := range []string{"/reset", "/revoke"} {
		resp := app.Do(http.MethodPost, base+action, nil, viewer)
		if resp.Status != http.StatusForbidden {
			t.Fatalf("viewer %s status = %d, body = %s", action, resp.Status, resp.Body)
		}
		resp.FailWith(t, "A0301")
	}

	// 列表/详情不回明文令牌，只回 hasPublishToken。
	for _, path := range []string{"/api/screens?page=1&pageSize=50", "/api/screens/" + strconv.FormatUint(uint64(screen.ID), 10)} {
		resp := app.Do(http.MethodGet, path, nil, admin).OK(t)
		if strings.Contains(resp.Body, oldToken) {
			t.Fatalf("GET %s 泄漏明文令牌", path)
		}
		if !strings.Contains(resp.Body, `"hasPublishToken":true`) {
			t.Fatalf("GET %s 应含 hasPublishToken:true, body = %s", path, resp.Body)
		}
	}

	// 管理员重置：返回新令牌，旧令牌投放 403 B0541，新令牌可用。
	resp := app.Do(http.MethodPost, base+"/reset", nil, admin).OK(t)
	var reset struct {
		PublishToken string `json:"publishToken"`
	}
	resp.Decode(t, &reset)
	if len(reset.PublishToken) != 48 || reset.PublishToken == oldToken {
		t.Fatalf("重置应返回新令牌: %s", resp.Body)
	}
	app.Do(http.MethodGet, "/api/publish/screens/demo-overview/view?token="+oldToken, nil, "").
		FailWith(t, "B0541")
	app.Do(http.MethodGet, "/api/publish/screens/demo-overview/view?token="+reset.PublishToken, nil, "").OK(t)

	// 撤销：旧（新）令牌立即 403。
	resp = app.Do(http.MethodPost, base+"/revoke", nil, admin).OK(t)
	if strings.Contains(resp.Body, reset.PublishToken) {
		t.Fatalf("撤销响应不应回令牌: %s", resp.Body)
	}
	revoked := app.Do(http.MethodGet, "/api/publish/screens/demo-overview/view?token="+reset.PublishToken, nil, "")
	if revoked.Status != http.StatusForbidden {
		t.Fatalf("撤销后投放 status = %d, body = %s", revoked.Status, revoked.Body)
	}
	revoked.FailWith(t, "B0541")

	// 审计落库：重置/撤销各一条，操作者 admin，详情不含令牌明文。
	var rows []struct {
		Username string
		Action   string
		Detail   string
	}
	if err := app.App.DB().Table("sys_audit").
		Where("action IN ?", []string{"screen.publishTokenReset", "screen.publishTokenRevoke"}).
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
		if strings.Contains(r.Detail, oldToken) || strings.Contains(r.Detail, reset.PublishToken) {
			t.Errorf("审计详情泄漏令牌明文: %s", r.Detail)
		}
	}
}
