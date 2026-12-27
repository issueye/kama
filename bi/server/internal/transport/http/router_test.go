package http_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/samber/do"

	"bi/internal/apptest"
	"bi/internal/driver"
)

// 本文件是路由层的框架级回归：健康检查、统一响应包（含 404/405 与 traceId）、
// SPA 静态托管与目录穿越拦截。用例一律跑在 apptest 的完整应用上（框架内核 + 全部 BI 模块
// + 真实配置/迁移/种子），因此断言的是**生产装配链路**，而不是裸容器拼出来的近似环境。
//
// 与迁移前的差异：旧用例自建 do 容器并调用已删除的 transporthttp.NewRouter；
// 现在路由由各模块的 RegisterXxxRoutes 挂在框架 /api 组上（见 internal/modules）。
// 静态托管由框架的 NotFoundHandler 承担，外部目录经 BI_TEST_STATIC_* 环境变量配置。

// unlimitedQuotas 是"只求流量放行"的授权配额：7 个资源键全部 -1（无限）。
// 授权门禁（platform 模块的 APIGuard）挂在 /api 组上，除白名单外的接口都必须先有有效授权，
// 因此凡是要打到业务 handler 的用例都要先 IssueLicense。
func unlimitedQuotas() map[string]int {
	return map[string]int{
		"screen": -1, "template": -1, "composite": -1,
		"datasource": -1, "dataset": -1, "member": -1, "announcement": -1,
	}
}

// doRaw 发一次原始 HTTP 请求：需要检查响应头、或发送非 JSON 请求体（multipart）时使用；
// 常规的状态码/业务码断言仍走 apptest 的 Do。
func doRaw(t *testing.T, app *apptest.App, method, path string, body []byte, contentType string, token apptest.Token) (*http.Response, []byte) {
	t.Helper()

	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequest(method, app.Server.URL+path, reader)
	if err != nil {
		t.Fatalf("构造请求 %s %s 失败: %v", method, path, err)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+string(token))
	}
	resp, err := app.Server.Client().Do(req)
	if err != nil {
		t.Fatalf("请求 %s %s 失败: %v", method, path, err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("读取 %s %s 响应失败: %v", method, path, err)
	}
	return resp, raw
}

// writeFile 在 dir 下写一个文件（自动建父目录），供静态托管用例造夹具。
func writeFile(t *testing.T, dir, name, content string) {
	t.Helper()
	full := filepath.Join(dir, name)
	if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

// closeBizPools 在用例结束时释放业务数据源连接池。
//
// 取数会把业务库（sqlite 文件）连接挂到 platform 模块的 driver.Manager 上，而 apptest
// 只关闭元数据库、不执行容器的 ShutdownRegistry；不释放的话临时目录里的业务库在 Windows
// 上删不掉（TempDir 清理报 "file is being used by another process"）。
func closeBizPools(t *testing.T, app *apptest.App) {
	t.Helper()
	t.Cleanup(func() {
		if mgr, err := do.Invoke[*driver.Manager](app.App.Injector()); err == nil && mgr != nil {
			mgr.CloseAll()
		}
	})
}

// itoa 是无符号整数转十进制串（路径参数拼接用），避免为一个用例引入 strconv 的重复 import。
func itoa(v uint) string {
	if v == 0 {
		return "0"
	}
	buf := make([]byte, 0, 20)
	for v > 0 {
		buf = append([]byte{byte('0' + v%10)}, buf...)
		v /= 10
	}
	return string(buf)
}

// TestHealthz 探活接口必须给出状态、驱动与运行时长，且不依赖授权（框架挂在 /api 之外）。
func TestHealthz(t *testing.T) {
	app := apptest.NewApp(t, true)

	resp, raw := doRaw(t, app, http.MethodGet, "/healthz", nil, "", "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, body = %s", resp.StatusCode, raw)
	}
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatalf("healthz 不是合法 JSON: %v（%s）", err, raw)
	}
	if body["status"] != "ok" || body["db"] != "up" {
		t.Errorf("healthz = %v，期望 status=ok db=up", body)
	}
	if body["driver"] != "sqlite" {
		t.Errorf("driver = %v，应为 sqlite", body["driver"])
	}
	if _, ok := body["uptimeSec"]; !ok {
		t.Errorf("healthz 缺少 uptimeSec: %v", body)
	}
}

// DOC-04 §1.2：任何错误都必须是统一响应包，不能是 gin 默认的 404 文本。
func TestUnknownAPIPathReturnsEnvelope(t *testing.T) {
	app := apptest.NewApp(t, true)

	resp, raw := doRaw(t, app, http.MethodGet, "/api/not-exist", nil, "", "")
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %d, body = %s", resp.StatusCode, raw)
	}
	var body struct {
		Code    string `json:"code"`
		Message string `json:"message"`
		Data    *any   `json:"data"`
		TraceID string `json:"traceId"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatalf("404 响应不是统一响应包: %v / %s", err, raw)
	}
	if body.Code != "A0400" {
		t.Errorf("code = %s，应为 A0400", body.Code)
	}
	if body.Data != nil {
		t.Errorf("失败响应 data 应为 null，实际 %v", body.Data)
	}
	if body.TraceID == "" || resp.Header.Get("X-Request-Id") != body.TraceID {
		t.Errorf("traceId/X-Request-Id 不匹配: %q vs %q", body.TraceID, resp.Header.Get("X-Request-Id"))
	}
}

// 未登记方法也必须走统一响应包（框架对 405 用 A0405，原实现回 A0400，迁移后按框架口径）。
func TestMethodNotAllowedReturnsEnvelope(t *testing.T) {
	app := apptest.NewApp(t, true)

	resp, raw := doRaw(t, app, http.MethodDelete, "/healthz", nil, "", "")
	if resp.StatusCode >= 500 {
		t.Fatalf("未登记方法不应触发 5xx，实际 %d: %s", resp.StatusCode, raw)
	}
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil || body["code"] == nil {
		t.Fatalf("响应不是统一响应包: %v / %s", err, raw)
	}
	if body["code"] != "A0405" {
		t.Errorf("未登记方法的业务码 = %v，应为 A0405", body["code"])
	}
}

func TestRequestIDHeaderRoundTrip(t *testing.T) {
	app := apptest.NewApp(t, true)

	resp, _ := doRaw(t, app, http.MethodGet, "/api/whatever", nil, "", "")
	if resp.Header.Get("X-Request-Id") == "" {
		t.Error("响应头缺少 X-Request-Id")
	}
}

// 外部静态目录的 SPA 托管：真实文件原样返回，前端深链接回退 index.html，
// /api 前缀在任何模式下都不被 index.html 吞掉（必须回统一响应包）。
//
// 说明：迁移后内嵌产物（EmbedStatic = static.DistFS()）由 main.go 交给框架，
// apptest 的装配未暴露该选项，因此"仅内嵌、无外部目录"那一档无法在本包复现——
// 这里覆盖的是框架 NotFoundHandler 的外部目录分支（生产同款代码路径）。
func TestSPAHistoryFallbackFromStaticDir(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, dir, "index.html", "<!doctype html><title>BI</title>")
	writeFile(t, dir, filepath.Join("assets", "app.js"), "console.log(1)")
	t.Setenv("BI_TEST_STATIC_ENABLE", "true")
	t.Setenv("BI_TEST_STATIC_DIR", dir)

	app := apptest.NewApp(t, true)

	// 根路径：index.html
	resp, raw := doRaw(t, app, http.MethodGet, "/", nil, "", "")
	if resp.StatusCode != http.StatusOK || !strings.Contains(strings.ToLower(string(raw)), "<!doctype html") {
		t.Errorf("根路径静态托管失败: %d %q", resp.StatusCode, raw)
	}

	// 前端深链接：无对应文件 → index.html
	resp, raw = doRaw(t, app, http.MethodGet, "/screen/1/view", nil, "", "")
	if resp.StatusCode != http.StatusOK || !strings.HasPrefix(string(raw), "<!doctype html>") {
		t.Errorf("history fallback 失败: %d %q", resp.StatusCode, raw)
	}

	// 真实静态文件原样返回
	resp, raw = doRaw(t, app, http.MethodGet, "/assets/app.js", nil, "", "")
	if resp.StatusCode != http.StatusOK || string(raw) != "console.log(1)" {
		t.Errorf("静态文件命中失败: %d %q", resp.StatusCode, raw)
	}

	// /api 前缀即使在 static 模式下也必须回统一包，不能被 index.html 吞掉
	resp, raw = doRaw(t, app, http.MethodGet, "/api/nope", nil, "", "")
	if resp.StatusCode != http.StatusNotFound || !strings.Contains(string(raw), "A0400") {
		t.Errorf("static 模式下 /api 404 未走统一包: %d %s", resp.StatusCode, raw)
	}
}

func TestStaticPathTraversalBlocked(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, dir, "index.html", "<!doctype html>")
	secret := filepath.Join(dir, "..", "outside.txt")
	if err := os.WriteFile(secret, []byte("TOP-SECRET"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("BI_TEST_STATIC_ENABLE", "true")
	t.Setenv("BI_TEST_STATIC_DIR", dir)

	app := apptest.NewApp(t, true)

	resp, raw := doRaw(t, app, http.MethodGet, "/../outside.txt", nil, "", "")
	if strings.Contains(string(raw), "TOP-SECRET") {
		t.Errorf("静态目录穿越未被拦截: %d %s", resp.StatusCode, raw)
	}
	if resp.StatusCode != http.StatusNotFound {
		t.Errorf("穿越请求应回 404（不得回退 index.html 之外的越界文件），实际 %d %s", resp.StatusCode, raw)
	}
}
