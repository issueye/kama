// Package config 承载授权管理系统管理后台的运行配置。
// 默认值 + 命令行 flag + 环境变量（LICENSE_* 前缀）三层覆盖；配置经 LICENSE_* 环境变量
// 桥接给 adminserver 框架（框架 env 优先级最高）。
package config

import (
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
	adminsso "kama/backend/pkg/adminserver/builtin/sso"
)

// DefaultConfigPath 默认配置文件路径。
const DefaultConfigPath = "configs/config.yaml"

// DefaultYAMLTemplate 默认配置文件内容模板。
const DefaultYAMLTemplate = `# license 授权管理后台配置文件
# 覆盖优先级：命令行 Flag > 环境变量（LICENSE_* / LICENSE_SSO_*）> 本配置文件 > 内置默认值

server:
  addr: 127.0.0.1:7800
  mode: release

data:
  dsn: ./data/license-admin.db
  # seedDemoUsers: 首次部署是否自动播种演示账号（admin/issuer/viewer）。
  # 保持 false 时首次打开网页将进入「初始化向导」由您创建自己的超级管理员。
  seedDemoUsers: false

keys:
  privatePath: ./keys/ed25519.key
  publicPath: ./keys/ed25519.pub

# 短周期签发（决策 D2）：未填到期默认 90 天，单次有效期上限默认 90 天；
# 永久授权须签发请求显式 permanentConfirmed=true。环境变量
# LICENSE_DEFAULT_VALIDITY_DAYS / LICENSE_MAX_VALIDITY_DAYS 可覆盖。
issuance:
  defaultValidityDays: 90
  maxValidityDays: 90

auth:
  # 必须注入随机密钥（或环境变量 LICENSE_AUTH_JWT_SECRET）；release 下已知默认值拒绝启动
  jwtSecret: ""

log:
  level: info
  format: text

# SSO 单点登录配置（可选，默认关闭）
# SSO 仅用于管理后台控制台登录，绝不接触 Ed25519 签发私钥
sso:
  enabled: false
  providerId: base
  providerName: Base 统一身份中心
  issuer: http://127.0.0.1:7802
  discoveryURL: ""
  clientID: license
  clientSecret: ""
  redirectURI: http://127.0.0.1:5189/api/auth/sso/base/callback
  allowedOrigins:
    - http://127.0.0.1:5189
  scopes: [openid, profile, email]
  transactionKey: ""
  stateTTLSec: 300
  ticketTTLSec: 60
  autoProvision: false
  defaultRole: role-viewer
  groupRoleMapping: {}
`

// Config 是管理后台的全部运行配置。
type Config struct {
	Server   Server   `yaml:"server"`
	Data     Data     `yaml:"data"`
	Keys     Keys     `yaml:"keys"`
	Issuance Issuance `yaml:"issuance"`
	Auth     Auth     `yaml:"auth"`
	SSO      SSO      `yaml:"sso"`
	Log      Log      `yaml:"log"`
}

type Server struct {
	// Addr 监听地址。默认仅本机回环：签发后台持私钥，不暴露到非回环地址。
	Addr string `yaml:"addr"`
	// Mode 传递给 gin：debug / release / test。
	Mode string `yaml:"mode"`
}

type Data struct {
	// DSN 是 SQLite 数据库文件路径（用户/角色/权限/授权记录/审计/设置）。
	DSN string `yaml:"dsn"`
	// SeedDemoUsers 是否播种演示账号（admin/issuer/viewer）。默认为 false（首次启动进入初始化向导）。
	SeedDemoUsers bool `yaml:"seedDemoUsers"`
}

// Issuance 短周期签发策略（决策 D2=A+C）：默认有效期与单次上限（天）。
type Issuance struct {
	DefaultValidityDays int `yaml:"defaultValidityDays"`
	MaxValidityDays     int `yaml:"maxValidityDays"`
}

type Keys struct {
	// PrivatePath / PublicPath 指向签发密钥对，与 CLI sign/verify 共用同一份。
	PrivatePath string `yaml:"privatePath"`
	PublicPath  string `yaml:"publicPath"`
}

type Auth struct {
	// JWTSecret 必须经配置文件或 LICENSE_AUTH_JWT_SECRET 注入随机值；留空落回框架已知默认值，release 下拒绝启动。
	JWTSecret  string        `yaml:"jwtSecret"`
	Issuer     string        `yaml:"issuer"`
	AccessTTL  time.Duration `yaml:"accessTTL"`
	RefreshTTL time.Duration `yaml:"refreshTTL"`
}

type SSO struct {
	Enabled          bool              `yaml:"enabled"`
	ProviderID       string            `yaml:"providerId"`
	ProviderName     string            `yaml:"providerName"`
	Issuer           string            `yaml:"issuer"`
	DiscoveryURL     string            `yaml:"discoveryURL"`
	ClientID         string            `yaml:"clientID"`
	ClientSecret     string            `yaml:"clientSecret"`
	RedirectURI      string            `yaml:"redirectURI"`
	AllowedOrigins   []string          `yaml:"allowedOrigins"`
	Scopes           []string          `yaml:"scopes"`
	TransactionKey   string            `yaml:"transactionKey"`
	StateTTLSec      int               `yaml:"stateTTLSec"`
	TicketTTLSec     int               `yaml:"ticketTTLSec"`
	AutoProvision    bool              `yaml:"autoProvision"`
	DefaultRole      string            `yaml:"defaultRole"`
	GroupRoleMapping map[string]string `yaml:"groupRoleMapping"`
}

type Log struct {
	Level  string `yaml:"level"`
	Format string `yaml:"format"`
}

// Default 返回按 license CLI 约定的默认配置。
func Default() *Config {
	return &Config{
		Server: Server{Addr: "127.0.0.1:7800", Mode: "release"},
		Data: Data{
			DSN:           "./data/license-admin.db",
			SeedDemoUsers: false,
		},
		Keys: Keys{
			PrivatePath: "./keys/ed25519.key",
			PublicPath:  "./keys/ed25519.pub",
		},
		Issuance: Issuance{DefaultValidityDays: 90, MaxValidityDays: 90},
		Auth: Auth{
			Issuer:     "license-admin",
			AccessTTL:  2 * time.Hour,
			RefreshTTL: 7 * 24 * time.Hour,
		},
		SSO: SSO{ProviderID: "base", ProviderName: "Base 统一身份中心", ClientID: "license",
			RedirectURI: "http://127.0.0.1:5189/api/auth/sso/base/callback", AllowedOrigins: []string{"http://127.0.0.1:5189"},
			Scopes: []string{"openid", "profile", "email"}, StateTTLSec: 300, TicketTTLSec: 60},
		Log: Log{Level: "info", Format: "text"},
	}
}

// ResolveConfigPath 解析并规范化配置文件路径。
// 当传入默认路径 "configs/config.yaml" 且该文件不存在时：
// 1. 若当前目录下存在 "config/config.yaml"，优先沿用该文件；
// 2. 若当前目录下存在 "config" 目录，则落入 "config/config.yaml"；
// 3. 否则维持 "configs/config.yaml"。
func ResolveConfigPath(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		path = DefaultConfigPath
	}
	if filepath.Clean(path) == filepath.Clean(DefaultConfigPath) {
		if _, err := os.Stat(path); err == nil {
			return path
		}
		altPath := filepath.Join("config", "config.yaml")
		if _, err := os.Stat(altPath); err == nil {
			return altPath
		}
		if fi, err := os.Stat("config"); err == nil && fi.IsDir() {
			return altPath
		}
	}
	return path
}

// GenerateIfMissing 在 path 不存在时自动创建父目录并写出一份默认配置文件。
// 返回是否发生了生成。文件权限设为 0644（目录为 0755）。
// SSOConfig 把 license 的 SSO 配置适配为共享 adminserver/builtin/sso 的 provider 配置。
// ProviderID 缺省固定 "base"（与前端 `/api/auth/sso/base/*` 路径一致）。
func (c Config) SSOConfig() adminsso.Config {
	defaultRoles := make([]string, 0, 1)
	if r := strings.TrimSpace(c.SSO.DefaultRole); r != "" {
		defaultRoles = append(defaultRoles, r)
	}
	providerID := strings.TrimSpace(c.SSO.ProviderID)
	if providerID == "" {
		providerID = "base"
	}
	return adminsso.Config{
		Enabled:           c.SSO.Enabled,
		ProviderID:        providerID,
		ProviderName:      c.SSO.ProviderName,
		Issuer:            c.SSO.Issuer,
		DiscoveryURL:      c.SSO.DiscoveryURL,
		ClientID:          c.SSO.ClientID,
		ClientSecret:      c.SSO.ClientSecret,
		RedirectURI:       c.SSO.RedirectURI,
		Scopes:            append([]string(nil), c.SSO.Scopes...),
		AllowedOrigins:    append([]string(nil), c.SSO.AllowedOrigins...),
		AutoProvision:     c.SSO.AutoProvision,
		DefaultRoleCodes:  defaultRoles,
		GroupRoleMapping:  cloneStringMap(c.SSO.GroupRoleMapping),
		TransactionSecret: c.SSO.TransactionKey,
		TransactionTTL:    time.Duration(c.SSO.StateTTLSec) * time.Second,
		TicketTTL:         time.Duration(c.SSO.TicketTTLSec) * time.Second,
	}
}

func cloneStringMap(in map[string]string) map[string]string {
	if in == nil {
		return nil
	}
	out := make(map[string]string, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func GenerateIfMissing(path string) (bool, error) {
	if strings.TrimSpace(path) == "" {
		path = DefaultConfigPath
	}
	if _, err := os.Stat(path); err == nil {
		return false, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return false, fmt.Errorf("检查配置文件 %s 失败: %w", path, err)
	}

	dir := filepath.Dir(path)
	if dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return false, fmt.Errorf("创建配置目录 %s 失败: %w", dir, err)
		}
	}

	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		if errors.Is(err, os.ErrExist) {
			return false, nil
		}
		return false, fmt.Errorf("创建配置文件 %s 失败: %w", path, err)
	}
	defer func() { _ = f.Close() }()

	if _, err := f.WriteString(DefaultYAMLTemplate); err != nil {
		return false, fmt.Errorf("写入配置文件 %s 失败: %w", path, err)
	}
	return true, nil
}

// LoadYAML 读取 typed YAML；若配置文件缺失则自动生成默认配置；SSO 环境变量最后覆盖。
func LoadYAML(path string) (*Config, error) {
	path = ResolveConfigPath(path)
	if generated, err := GenerateIfMissing(path); err != nil {
		return nil, err
	} else if generated {
		fmt.Printf("未检测到配置文件，已在 %s 自动生成默认配置\n", path)
	}

	cfg := Default()
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("读取配置文件 %s 失败: %w", path, err)
	}
	if err = yaml.Unmarshal(raw, cfg); err != nil {
		return nil, fmt.Errorf("解析配置文件 %s 失败: %w", path, err)
	}
	applyIssuanceEnv(cfg)
	if err = ApplySSOEnv(cfg); err != nil {
		return nil, err
	}
	if err = cfg.ValidateSSO(); err != nil {
		return nil, fmt.Errorf("SSO 配置校验失败: %w", err)
	}
	return cfg, nil
}

func ApplySSOEnv(c *Config) error {
	setBool(os.Getenv("LICENSE_SSO_ENABLED"), &c.SSO.Enabled)
	setString(os.Getenv("LICENSE_SSO_ISSUER"), &c.SSO.Issuer)
	setString(os.Getenv("LICENSE_SSO_CLIENT_ID"), &c.SSO.ClientID)
	setString(os.Getenv("LICENSE_SSO_CLIENT_SECRET"), &c.SSO.ClientSecret)
	setString(os.Getenv("LICENSE_SSO_REDIRECT_URI"), &c.SSO.RedirectURI)
	setString(os.Getenv("LICENSE_SSO_TRANSACTION_KEY"), &c.SSO.TransactionKey)
	setCSV(os.Getenv("LICENSE_SSO_ALLOWED_ORIGINS"), &c.SSO.AllowedOrigins)
	setCSV(os.Getenv("LICENSE_SSO_SCOPES"), &c.SSO.Scopes)
	setBool(os.Getenv("LICENSE_SSO_AUTO_PROVISION"), &c.SSO.AutoProvision)
	setString(os.Getenv("LICENSE_SSO_DEFAULT_ROLE"), &c.SSO.DefaultRole)
	return c.ValidateSSO()
}

func (c *Config) ValidateSSO() error {
	if !c.SSO.Enabled {
		return nil
	}
	if c.SSO.ProviderID != "base" {
		return fmt.Errorf("sso.providerId 必须为 base")
	}
	if err := validSSOURL(c.SSO.Issuer, "sso.issuer", true); err != nil {
		return err
	}
	if c.SSO.DiscoveryURL != "" {
		if err := validSSOURL(c.SSO.DiscoveryURL, "sso.discoveryURL", false); err != nil {
			return err
		}
	}
	if c.SSO.ClientID == "" {
		return fmt.Errorf("sso.clientID 不能为空")
	}
	redirect, err := url.Parse(c.SSO.RedirectURI)
	if err != nil {
		return err
	}
	allowed := false
	for _, raw := range c.SSO.AllowedOrigins {
		origin := strings.TrimRight(strings.TrimSpace(raw), "/")
		if origin == redirect.Scheme+"://"+redirect.Host {
			allowed = true
		}
		if err = validSSOURL(origin, "sso.allowedOrigins", false); err != nil {
			return err
		}
	}
	if !allowed || redirect.Path != "/api/auth/sso/base/callback" || redirect.RawQuery != "" {
		return fmt.Errorf("sso.redirectURI 必须是 allowedOrigins 下精确的 /api/auth/sso/base/callback")
	}
	hasOpenID := false
	for _, scope := range c.SSO.Scopes {
		hasOpenID = hasOpenID || scope == "openid"
	}
	if !hasOpenID {
		return fmt.Errorf("sso.scopes 必须包含 openid")
	}
	if c.SSO.DefaultRole == "admin" {
		return fmt.Errorf("sso.defaultRole 不能为 admin")
	}
	for group, role := range c.SSO.GroupRoleMapping {
		if strings.TrimSpace(group) == "" || strings.TrimSpace(role) == "" {
			return fmt.Errorf("sso.groupRoleMapping 不允许空值")
		}
		if role == "admin" {
			return fmt.Errorf("sso.groupRoleMapping 不能映射 admin")
		}
	}
	if c.SSO.StateTTLSec <= 0 || c.SSO.StateTTLSec > 600 || c.SSO.TicketTTLSec <= 0 || c.SSO.TicketTTLSec > 300 {
		return fmt.Errorf("SSO TTL 超出范围")
	}
	key, err := hex.DecodeString(strings.TrimSpace(c.SSO.TransactionKey))
	if err != nil || len(key) != 32 {
		return fmt.Errorf("sso.transactionKey 必须是 32 字节密钥的 hex")
	}
	return nil
}
func validSSOURL(raw, name string, issuer bool) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || !u.IsAbs() || u.Host == "" || u.User != nil || u.Fragment != "" || (issuer && u.RawQuery != "") {
		return fmt.Errorf("%s 必须是绝对 URL", name)
	}
	if u.Scheme == "https" {
		return nil
	}
	ip := net.ParseIP(u.Hostname())
	if u.Scheme == "http" && (strings.EqualFold(u.Hostname(), "localhost") || (ip != nil && ip.IsLoopback())) {
		return nil
	}
	return fmt.Errorf("%s 必须使用 https（仅回环地址允许开发用 http）", name)
}
func setString(v string, dst *string) {
	if v = strings.TrimSpace(v); v != "" {
		*dst = v
	}
}
func setBool(v string, dst *bool) {
	if v = strings.TrimSpace(v); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			*dst = b
		}
	}
}
func setCSV(v string, dst *[]string) {
	if strings.TrimSpace(v) == "" {
		return
	}
	var out []string
	for _, p := range strings.Split(v, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	if len(out) > 0 {
		*dst = out
	}
}

// ApplyFlags 用 `license web` 的命令行参数覆盖默认值，环境变量（LICENSE_*）在 flag 未显式
// 传入时兜底：LICENSE_ADDR / LICENSE_DATA / LICENSE_KEY / LICENSE_PUB。
func (c *Config) ApplyFlags(addr, data, key, pub string) {
	assign(&c.Server.Addr, addr, "LICENSE_ADDR")
	assign(&c.Data.DSN, data, "LICENSE_DATA")
	assign(&c.Keys.PrivatePath, key, "LICENSE_KEY")
	assign(&c.Keys.PublicPath, pub, "LICENSE_PUB")
}

// Prepare 保证数据库文件目录存在（空目录也能首启成功）。
func (c *Config) Prepare() error {
	if dir := filepath.Dir(c.Data.DSN); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return err
		}
	}
	return nil
}

func assign(dst *string, flagVal, envKey string) {
	*dst = firstNonEmpty(flagVal, env(envKey), *dst)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func env(key string) string { return strings.TrimSpace(os.Getenv(key)) }

// envSeconds 保留给后续按环境变量覆盖 TTL 的扩展点。
func envSeconds(key string) (time.Duration, bool) {
	raw := env(key)
	if raw == "" {
		return 0, false
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return 0, false
	}
	return time.Duration(n) * time.Second, true
}

// ValidateLoopback 强制签发台仅监听回环地址（红线：持私钥不对外暴露）。
// 逃生阀 LICENSE_ALLOW_NON_LOOPBACK=1 仅供容器端口映射等受控场景，调用方须打告警。
func (c *Config) ValidateLoopback() error {
	host, _, err := net.SplitHostPort(strings.TrimSpace(c.Server.Addr))
	if err != nil {
		return fmt.Errorf("server.addr=%q 不是合法的 host:port", c.Server.Addr)
	}
	host = strings.Trim(host, "[]")
	if host == "localhost" {
		return nil
	}
	if ip := net.ParseIP(host); ip != nil && ip.IsLoopback() {
		return nil
	}
	if os.Getenv("LICENSE_ALLOW_NON_LOOPBACK") == "1" {
		return nil
	}
	return fmt.Errorf("server.addr=%q 不是回环地址：签发台持私钥仅允许 127.0.0.1/::1/localhost（受控场景可设 LICENSE_ALLOW_NON_LOOPBACK=1）", c.Server.Addr)
}

// applyIssuanceEnv 用环境变量覆盖短周期签发策略（非法值忽略，保留配置/默认）。
func applyIssuanceEnv(c *Config) {
	if v, err := strconv.Atoi(strings.TrimSpace(os.Getenv("LICENSE_DEFAULT_VALIDITY_DAYS"))); err == nil && v > 0 {
		c.Issuance.DefaultValidityDays = v
	}
	if v, err := strconv.Atoi(strings.TrimSpace(os.Getenv("LICENSE_MAX_VALIDITY_DAYS"))); err == nil && v > 0 {
		c.Issuance.MaxValidityDays = v
	}
}
