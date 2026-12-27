// Package apptest 提供「完整应用」级测试设施：adminserver 内核 + 全部 BI 业务模块 +
// httptest 服务，供路由冒烟、鉴权/授权门禁、配额与端到端用例使用。
//
// 与 internal/testutil 的分工：本包会 import internal/modules，因此**不能**被
// repository / service 等被 modules 依赖的包的内测试引用（会形成 import cycle）；
// 那些包用 internal/testutil 的临时库即可。
package apptest

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/license"

	"bi/internal/config"
	"bi/internal/modules"
)

// testDatasourceKey 是测试用的数据源密钥（64 位 hex = 32 字节，AES-256）。
const testDatasourceKey = "0f1e2d3c4b5a69788796a5b4c3d2e1f02f3e4d5c6b7a8910a1b2c3d4e5f60718"

// App 是一个跑在临时目录上的完整应用。
type App struct {
	T      *testing.T
	Server *httptest.Server
	App    *adminserver.Application
	// Dir 是本次用例的临时工作目录（配置、元数据库与上传文件都在其中）。
	Dir string
}

// NewApp 构建完整应用：写入临时配置 → 装配 → 迁移与种子 → 起 httptest 服务。
// seed 为 true 时执行模块种子（含演示账号 admin/Admin@123，与 DOC-04 §7 一致）。
func NewApp(t *testing.T, seed bool) *App {
	t.Helper()

	dir := t.TempDir()
	configPath := filepath.Join(dir, "config.yaml")
	if err := os.WriteFile(configPath, []byte(testConfigYAML(dir, seed)), 0o600); err != nil {
		t.Fatalf("apptest: 写入临时配置失败: %v", err)
	}

	// 种子里的演示数据源用相对路径 data/demo.db：把工作目录切到本次用例的临时目录，
	// 避免测试在包目录里留下 data/ 残留（配置里的元数据库路径是绝对路径，不受影响）。
	t.Chdir(dir)

	hostCfg := config.Default()
	orgUnits := modules.NewOrgUnitGate()

	app := adminserver.New(adminserver.Options{
		AppName:              "bi-test",
		EnvPrefix:            "BI_TEST_",
		DefaultTitle:         "BI 大屏系统 测试实例",
		ConfigPath:           configPath,
		HostConfig:           hostCfg,
		UserOrgUnitValidator: orgUnits,
	})
	// Keep the complete app aligned with production: the shared OIDC module is
	// explicit even when the host config leaves it disabled.
	app.RegisterModule(modules.NewSSOModule(*hostCfg))
	for _, mod := range modules.All(orgUnits) {
		app.RegisterModule(mod)
	}

	if err := app.Build(); err != nil {
		t.Fatalf("apptest: 构建测试应用失败: %v", err)
	}

	server := httptest.NewServer(app.Engine())
	t.Cleanup(func() {
		server.Close()
		if sqlDB, err := app.DB().DB(); err == nil {
			_ = sqlDB.Close()
		}
	})

	return &App{T: t, Server: server, App: app, Dir: dir}
}

// ModelSetMatchesModules 断言 testutil.AllModels() 与各模块声明的实体集合一致，
// 防止「测试建表清单」与「生产迁移清单」静默漂移（漂移表现为某个用例的表不存在）。
func ModelSetMatchesModules(t *testing.T, declared []any, fromTestutil []any) {
	t.Helper()

	name := func(v any) string { return fmt.Sprintf("%T", v) }
	declaredSet := make(map[string]struct{}, len(declared))
	for _, m := range declared {
		declaredSet[name(m)] = struct{}{}
	}
	testSet := make(map[string]struct{}, len(fromTestutil))
	for _, m := range fromTestutil {
		testSet[name(m)] = struct{}{}
	}

	for key := range declaredSet {
		if _, ok := testSet[key]; !ok {
			t.Errorf("testutil.AllModels 缺少模块声明的实体 %s", key)
		}
	}
	for key := range testSet {
		if _, ok := declaredSet[key]; !ok {
			t.Errorf("testutil.AllModels 多出模块未声明的实体 %s", key)
		}
	}
}

// Token 是登录后的访问令牌。
type Token string

// Login 用账号口令登录并返回访问令牌。
func (a *App) Login(username, password string) Token {
	a.T.Helper()

	resp := a.Do(http.MethodPost, "/api/auth/login", map[string]string{"username": username, "password": password}, "")
	if resp.Status != http.StatusOK {
		a.T.Fatalf("apptest: 登录 %s 失败: status=%d body=%s", username, resp.Status, resp.Body)
	}
	var payload struct {
		Token       string `json:"token"`
		AccessToken string `json:"accessToken"`
	}
	if err := json.Unmarshal(resp.Data, &payload); err != nil {
		a.T.Fatalf("apptest: 解析登录响应失败: %v（data=%s）", err, resp.Data)
	}
	token := payload.Token
	if token == "" {
		token = payload.AccessToken
	}
	if token == "" {
		a.T.Fatalf("apptest: 登录响应没有访问令牌: %s", resp.Data)
	}
	return Token(token)
}

// AdminToken 返回超级管理员令牌：种子账号存在则直接登录，否则先用初始化向导创建超管。
func (a *App) AdminToken() Token {
	a.T.Helper()

	const password = "Admin@123"
	// 种子账号在库：直接登录。令牌字段一律交给 Login 解析（框架的登录响应是 accessToken，
	// 在这里另写一份 json 标签会静默漏读、继而误走初始化向导）。
	if resp := a.Do(http.MethodPost, "/api/auth/login",
		map[string]string{"username": "admin", "password": password}, ""); resp.Code == "00000" {
		return a.Login("admin", password)
	}

	resp := a.Do(http.MethodPost, "/api/setup", map[string]string{"username": "admin", "password": password}, "")
	if resp.Code != "00000" {
		a.T.Fatalf("apptest: 初始化超管失败: code=%s body=%s", resp.Code, resp.Body)
	}
	return a.Login("admin", password)
}

// Response 是统一响应包的解析结果：状态码 + code + 原始 data。
type Response struct {
	Status int
	Code   string
	Data   json.RawMessage
	Body   string
}

// OK 断言响应业务码为成功。
func (r Response) OK(t *testing.T) Response {
	t.Helper()
	if r.Code != "00000" {
		t.Fatalf("期望成功响应，实际 code=%s status=%d body=%s", r.Code, r.Status, r.Body)
	}
	return r
}

// FailWith 断言响应业务码为期望值。
func (r Response) FailWith(t *testing.T, code string) Response {
	t.Helper()
	if r.Code != code {
		t.Fatalf("期望失败码 %s，实际 code=%s status=%d body=%s", code, r.Code, r.Status, r.Body)
	}
	return r
}

// Decode 把 data 解析进 dst。
func (r Response) Decode(t *testing.T, dst any) {
	t.Helper()
	if err := json.Unmarshal(r.Data, dst); err != nil {
		t.Fatalf("解析 data 失败: %v（data=%s）", err, r.Data)
	}
}

// Do 发起一次 API 调用（token 为空表示匿名）。body 为 nil 时不带请求体。
func (a *App) Do(method, path string, body any, token Token) Response {
	a.T.Helper()

	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			a.T.Fatalf("apptest: 序列化请求体失败: %v", err)
		}
		reader = bytes.NewReader(raw)
	}

	req, err := http.NewRequest(method, a.Server.URL+path, reader)
	if err != nil {
		a.T.Fatalf("apptest: 构造请求失败: %v", err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+string(token))
	}

	resp, err := a.Server.Client().Do(req)
	if err != nil {
		a.T.Fatalf("apptest: 请求 %s %s 失败: %v", method, path, err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		a.T.Fatalf("apptest: 读取响应失败: %v", err)
	}

	out := Response{Status: resp.StatusCode, Body: string(raw)}
	var envelope struct {
		Code string          `json:"code"`
		Data json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(raw, &envelope); err == nil {
		out.Code = envelope.Code
		out.Data = envelope.Data
	}
	return out
}

// IssueLicense 给测试实例导入一份自签授权（配额与功能由入参给定），
// 使授权门禁放行非白名单接口；quotas 传 nil 表示用版本预设。
func (a *App) IssueLicense(quotas map[string]int, features []string) {
	a.T.Helper()

	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		a.T.Fatalf("apptest: 生成 Ed25519 密钥失败: %v", err)
	}

	// 公钥经 PUT /api/license/public-key 落库（该接口在授权门禁白名单内）。
	token := a.AdminToken()
	a.Do(http.MethodPut, "/api/license/public-key",
		map[string]string{"publicKey": base64.StdEncoding.EncodeToString(pub)}, token).OK(a.T)

	payload := &license.Payload{
		V:         license.FormatVersion,
		LicenseID: "TEST-0001",
		Edition:   "enterprise",
		Licensee:  "测试实例",
		Quotas:    quotas,
		Features:  features,
		IssuedAt:  time.Now().Add(-time.Hour),
	}
	tokenText, _, err := license.Sign(priv, payload)
	if err != nil {
		a.T.Fatalf("apptest: 签发测试授权失败: %v", err)
	}
	a.Do(http.MethodPost, "/api/license/import", map[string]string{"token": tokenText}, token).OK(a.T)
}

// testConfigYAML 生成一份可跑通的测试配置：SQLite 落在临时目录，业务配置段与生产同构。
func testConfigYAML(dir string, seed bool) string {
	return fmt.Sprintf(`server:
  host: 127.0.0.1
  # 端口只影响 cfg.Addr()：用例统一走 httptest 的临时监听器，这里给一个合法值过配置校验。
  port: 18099
  mode: test
  readTimeout: 15
  writeTimeout: 30
  shutdownTimeout: 10
database:
  driver: sqlite
  dsn: %s
  maxIdle: 1
  maxOpen: 1
  logLevel: silent
  autoMigrate: true
  seed: %t
  seedDemoUsers: true
auth:
  jwtSecret: test-secret-please-change-32chars
  issuer: bi-test
  accessTTLMin: 120
  refreshTTLHour: 168
security:
  datasourceKey: %s
query:
  maxRows: 1000
  hardMaxRows: 10000
  timeoutSec: 10
  poolIdleMin: 5
map:
  tiandituToken: ""
license:
  publicKey: ""
resource:
  dir: %s
  maxImageMB: 10
  maxMediaMB: 200
cors:
  allowAll: true
log:
  level: warn
  format: text
`, filepath.ToSlash(filepath.Join(dir, "meta.db")), seed, testDatasourceKey, filepath.ToSlash(filepath.Join(dir, "uploads")))
}
