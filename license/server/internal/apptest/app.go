// Package apptest 提供「完整应用」级测试设施：adminserver 内核 + SSO 模块 + 授权域模块 +
// httptest 服务，供路由、鉴权 / 权限门禁、签发全链路与工作台用例使用。
//
// 本包会 import internal/modules，因此**不能**被 repository / service 等被 modules 依赖的包
// 的内测试引用（会形成 import cycle）。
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

	"gorm.io/gorm"

	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/builtin/sso"

	lsconfig "license/internal/config"
	licmod "license/internal/modules/license"
)

// App 是一个跑在临时目录上的完整应用。
type App struct {
	T      *testing.T
	Server *httptest.Server
	App    *adminserver.Application
	// Dir 是本次用例的临时工作目录（配置、元数据库与签发密钥都在其中）。
	Dir string
}

// NewApp 构建完整应用：写入临时配置 → 装配 → 迁移与种子 → 起 httptest 服务。
// 内置产品种子（bi）随模块 Seeds 一并写入。
func NewApp(t *testing.T) *App {
	t.Helper()

	dir := t.TempDir()
	configPath := filepath.Join(dir, "config.yaml")
	if err := os.WriteFile(configPath, []byte(testConfigYAML(dir)), 0o600); err != nil {
		t.Fatalf("apptest: 写入临时配置失败: %v", err)
	}
	t.Chdir(dir)

	// 宿主配置段：签发密钥落在临时目录，与生产 runWeb 同构（flag → env → yaml）。
	hostCfg := lsconfig.Default()
	hostCfg.Keys.PrivatePath = filepath.ToSlash(filepath.Join(dir, "keys", "ed25519.key"))
	hostCfg.Keys.PublicPath = filepath.ToSlash(filepath.Join(dir, "keys", "ed25519.pub"))

	t.Setenv("LICENSE_TEST_SERVER_HOST", "127.0.0.1")
	t.Setenv("LICENSE_TEST_SERVER_PORT", "18090")
	t.Setenv("LICENSE_TEST_DATABASE_DRIVER", "sqlite")
	t.Setenv("LICENSE_TEST_DATABASE_DSN", filepath.ToSlash(filepath.Join(dir, "meta.db")))

	app := adminserver.New(adminserver.Options{
		AppName:      "license-test",
		EnvPrefix:    "LICENSE_TEST_",
		DefaultTitle: "授权管理系统 测试实例",
		ConfigPath:   configPath,
		EmbedStatic:  os.DirFS(dir), // 空目录即可：用例不访问静态资源
	})
	app.RegisterModule(sso.NewModule(hostCfg.SSOConfig()))
	app.RegisterModule(licmod.NewModule(hostCfg))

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

// DB 返回应用数据库（用例直接核对落库结果）。
func (a *App) DB() *gorm.DB { return a.App.DB() }

// Token 是登录后的访问令牌。
type Token string

// Login 用账号口令登录并返回访问令牌。
func (a *App) Login(username, password string) Token {
	a.T.Helper()
	resp := a.Do(http.MethodPost, "/api/auth/login", map[string]string{"username": username, "password": password}, "")
	if resp.Code != "00000" {
		a.T.Fatalf("apptest: 登录 %s 失败: code=%s status=%d body=%s", username, resp.Code, resp.Status, resp.Body)
	}
	var payload struct {
		AccessToken string `json:"accessToken"`
	}
	if err := json.Unmarshal(resp.Data, &payload); err != nil || payload.AccessToken == "" {
		a.T.Fatalf("apptest: 登录响应没有 accessToken: %v（data=%s）", err, resp.Data)
	}
	return Token(payload.AccessToken)
}

// AdminToken 用初始化向导创建超管并登录。
func (a *App) AdminToken() Token {
	a.T.Helper()
	const password = "Admin@123"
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

// Created 断言响应为创建成功（HTTP 201 + 成功码）。
func (r Response) Created(t *testing.T) Response {
	t.Helper()
	if r.Status != http.StatusCreated || r.Code != "00000" {
		t.Fatalf("期望 201 创建成功，实际 code=%s status=%d body=%s", r.Code, r.Status, r.Body)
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
		out.Code, out.Data = envelope.Code, envelope.Data
	}
	return out
}

// Download 以附件形式取回授权原文（返回原始正文与状态码）。
func (a *App) Download(path string, token Token) (string, int) {
	a.T.Helper()
	req, err := http.NewRequest(http.MethodGet, a.Server.URL+path, nil)
	if err != nil {
		a.T.Fatalf("apptest: 构造下载请求失败: %v", err)
	}
	req.Header.Set("Authorization", "Bearer "+string(token))
	resp, err := a.Server.Client().Do(req)
	if err != nil {
		a.T.Fatalf("apptest: 下载失败: %v", err)
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ := io.ReadAll(resp.Body)
	return string(raw), resp.StatusCode
}

// GenerateKeyPair 生成一把一次性 Ed25519 密钥对（供用例自签 / 核对公钥）。
func GenerateKeyPair(t *testing.T) (ed25519.PrivateKey, ed25519.PublicKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("apptest: 生成 Ed25519 密钥失败: %v", err)
	}
	return priv, pub
}

// PublicB64 返回公钥的标准 base64（与 /api/key 的 publicKey 字段同形）。
func PublicB64(pub ed25519.PublicKey) string { return base64.StdEncoding.EncodeToString(pub) }

// testConfigYAML 生成一份可跑通的测试配置：SQLite 落在临时目录（由 LICENSE_TEST_DATABASE_DSN 覆盖）。
func testConfigYAML(dir string) string {
	return fmt.Sprintf(`server:
  host: 127.0.0.1
  # 端口只影响 cfg.Addr()：用例统一走 httptest 的临时监听器，这里给一个合法值过配置校验。
  port: 18090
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
  seed: true
auth:
  jwtSecret: test-secret-please-change-32chars
  issuer: license-test
  accessTTLMin: 120
  refreshTTLHour: 168
cors:
  allowAll: true
log:
  level: warn
  format: text
`, filepath.ToSlash(filepath.Join(dir, "meta.db")))
}
