package http_test

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"

	"bi/internal/apptest"
)

// 资源域路由冒烟（DOC-04 §3.15 #74~#78）。
//
// 迁移后资源路由由 asset 模块注册（internal/transport/http/routes_asset.go），
// 用例跑在完整应用上：上传走真鉴权与权限、静态访问走 public 组。
//
// 注意授权门禁的层级：/api/files/asset/* 虽免鉴权，但仍在 /api 组上受**授权门禁**管辖
// （白名单只含 /api/publish/ 等前缀），因此静态访问用例先导入授权——这一步本身就是
// 「免鉴权 ≠ 免授权」的口径回归。

// pngBody 是一段最小 PNG 魔数内容（service 只按魔数判类型，不解析图像）。
func pngBody() []byte { return append([]byte("\x89PNG\r\n\x1a\n"), 0x00, 0x00, 0x00, 0x0D) }

// uploadAsset 以 multipart 上传一个 PNG，返回响应与原始响应体。
func uploadAsset(t *testing.T, app *apptest.App, token apptest.Token) (apptest.Response, []byte) {
	t.Helper()

	buf := &bytes.Buffer{}
	writer := multipart.NewWriter(buf)
	part, err := writer.CreateFormFile("file", "x.png")
	if err != nil {
		t.Fatalf("构造 multipart 失败: %v", err)
	}
	if _, err := part.Write(pngBody()); err != nil {
		t.Fatalf("写入 multipart 失败: %v", err)
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("关闭 multipart 失败: %v", err)
	}

	resp, raw := doRaw(t, app, http.MethodPost, "/api/assets", buf.Bytes(), writer.FormDataContentType(), token)
	var envelope struct {
		Code string          `json:"code"`
		Data json.RawMessage `json:"data"`
	}
	_ = json.Unmarshal(raw, &envelope)
	return apptest.Response{Status: resp.StatusCode, Body: string(raw), Code: envelope.Code, Data: envelope.Data}, raw
}

// DOC-04 §3.15 #78：资源静态访问免鉴权，Content-Type 按扩展名给足。
// 资源文件的磁盘根目录是相对路径（filestore.AssetDir），用例把工作目录切到临时目录做落盘隔离。
func TestAssetFileStaticAccess(t *testing.T) {
	t.Chdir(t.TempDir())
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)
	admin := app.Login("admin", "Admin@123")

	resp, raw := uploadAsset(t, app, admin)
	if resp.Status != http.StatusCreated {
		t.Fatalf("上传资源失败(期望 201): status=%d body=%s", resp.Status, raw)
	}
	var uploaded struct {
		URL string `json:"url"`
	}
	resp.Decode(t, &uploaded)
	if uploaded.URL == "" {
		t.Fatalf("上传响应缺少 url: %s", raw)
	}

	// 静态访问：不带 Authorization 也应命中（`<img>` 直连无法携带 Bearer）。
	got, body := doRaw(t, app, http.MethodGet, uploaded.URL, nil, "", "")
	if got.StatusCode != http.StatusOK {
		t.Fatalf("静态访问 status = %d, body = %s", got.StatusCode, body)
	}
	if ctype := got.Header.Get("Content-Type"); ctype != "image/png" {
		t.Errorf("Content-Type = %q，应为 image/png", ctype)
	}
	if !bytes.Equal(body, pngBody()) {
		t.Error("静态访问内容与落盘内容不一致")
	}
	if got.Header.Get("Cache-Control") == "" {
		t.Error("静态访问应带 Cache-Control")
	}

	// 文件名白名单外的形态一律 404（不泄露目录结构）。
	bad, _ := doRaw(t, app, http.MethodGet, "/api/files/asset/not-uuid.png", nil, "", "")
	if bad.StatusCode != http.StatusNotFound {
		t.Errorf("非法文件名应 404, 实际 %d", bad.StatusCode)
	}
	tampered, _ := doRaw(t, app, http.MethodGet, strings.ReplaceAll(uploaded.URL, "png", "txt"), nil, "", "")
	if tampered.StatusCode != http.StatusNotFound {
		t.Errorf("篡改扩展名应 404, 实际 %d", tampered.StatusCode)
	}
}

// 资源写接口全部要求登录：未带令牌必须回统一包 A0200。
func TestAssetUploadRequiresAuth(t *testing.T) {
	t.Chdir(t.TempDir())
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil) // 先过授权门禁，才能验到鉴权层

	resp, raw := uploadAsset(t, app, "")
	if resp.Status != http.StatusUnauthorized {
		t.Fatalf("未登录上传 status = %d, body = %s", resp.Status, raw)
	}
	resp.FailWith(t, "A0200")
}
