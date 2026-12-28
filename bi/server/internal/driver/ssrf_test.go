package driver

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"testing"
	"time"

	"bi/internal/model/entity"
	"kama/backend/pkg/errcode"
)

// P1-4 SSRF 守卫：非公网地址判定、URL 快速校验、拨号层拦截与同源重定向判定。
func TestIsPublicIP(t *testing.T) {
	blocked := []string{
		"127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.1.1",
		"100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
		"192.0.2.1", "198.18.0.1", "240.0.0.1",
		"::1", "fe80::1", "fd00::1", "ff02::1", "::", "::ffff:127.0.0.1",
		"2001:db8::1",
	}
	for _, s := range blocked {
		if IsPublicIP(netip.MustParseAddr(s)) {
			t.Errorf("%s 应为非公网", s)
		}
	}
	for _, s := range []string{"8.8.8.8", "1.1.1.1", "203.0.114.1", "2606:4700:4700::1111"} {
		if !IsPublicIP(netip.MustParseAddr(s)) {
			t.Errorf("%s 应为公网", s)
		}
	}
}

func TestValidatePublicURL(t *testing.T) {
	for _, raw := range []string{
		"http://127.0.0.1:8099/api", "http://localhost/admin",
		"http://192.168.0.1/", "https://[::1]/", "ftp://8.8.8.8/",
		"http://printer.local/", "http:///nohost",
	} {
		if err := ValidatePublicURL(raw); err == nil {
			t.Errorf("%s 应被拒", raw)
		}
	}
	for _, raw := range []string{"https://api.example.com/v1", "http://8.8.8.8/x"} {
		if err := ValidatePublicURL(raw); err != nil {
			t.Errorf("%s 应放行: %v", raw, err)
		}
	}
}

// 拨号层拦截：目标是本机 httptest 服务（127.0.0.1），守卫客户端必须拒绝且不真正连通。
func TestGuardedClientBlocksLoopback(t *testing.T) {
	hit := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hit = true
		_, _ = w.Write([]byte(`[{"a":1}]`))
	}))
	defer srv.Close()

	client := GuardedHTTPClient(5*time.Second, true)
	resp, err := client.Get(srv.URL)
	if err == nil {
		resp.Body.Close()
		t.Fatal("守卫客户端应拒绝回环目标")
	}
	var be *errcode.BizError
	if !errors.As(err, &be) || be.Code.Code != "B0544" {
		t.Fatalf("应为 B0544，实际 %v", err)
	}
	if hit {
		t.Fatal("请求不应真正到达本机服务")
	}
}

func TestSameOrigin(t *testing.T) {
	mustParse := func(s string) *url.URL {
		u, err := url.Parse(s)
		if err != nil {
			t.Fatal(err)
		}
		return u
	}
	if !sameOrigin(mustParse("https://api.example.com/a"), mustParse("https://api.example.com:443/b")) {
		t.Error("默认端口同源应判定一致")
	}
	for _, pair := range [][2]string{
		{"https://api.example.com/a", "https://evil.example.com/a"},
		{"https://api.example.com/a", "http://api.example.com/a"},
		{"http://api.example.com:8080/a", "http://api.example.com/a"},
	} {
		if sameOrigin(mustParse(pair[0]), mustParse(pair[1])) {
			t.Errorf("%s → %s 不应同源", pair[0], pair[1])
		}
	}
}

// 投放 http 取数打内网/回环被拒（B0544）；登录态同一目标可正常取数（内网 API 合法）。
func TestExecuteHTTPRequestPublishBlocksPrivate(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`[{"month":"2026-1","amount":100}]`))
	}))
	defer srv.Close()

	ds := &entity.BiDataSource{Name: "内网API", Type: entity.DSHTTP, Host: srv.URL, Status: entity.StatusEnabled}
	ctx := context.Background()

	if _, err := ExecuteHTTPRequestPublish(ctx, ds, "", "/data", nil, nil); err == nil {
		t.Fatal("投放取数应拒绝回环目标")
	} else {
		var be *errcode.BizError
		if !errors.As(err, &be) || be.Code.Code != "B0544" {
			t.Fatalf("投放拒绝应为 B0544，实际 %v", err)
		}
	}

	res, err := ExecuteHTTPRequest(ctx, ds, "", "/data", nil, nil)
	if err != nil {
		t.Fatalf("登录态取数应正常: %v", err)
	}
	if res.Total != 1 {
		t.Fatalf("登录态结果行数不对: %+v", res)
	}
}
