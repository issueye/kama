// Package config 只承载 BI 大屏系统的**业务配置段**。
//
// 框架（adminserver）负责通用六段：server / database / auth / cors / log / static，
// 以及 database 覆盖文件与 `BI_*` 环境变量前缀；本包声明 BI 专属的五段，
// 由 main.go 通过 `adminserver.Options.HostConfig` 交给框架在同一份 config.yaml 里解析
// （见 backend/pkg/adminserver/config/host.go），因此：
//
//   - 键名与历史 config.yaml 完全一致（security / query / map / license / resource / sso）；
//   - 环境变量名沿用历史约定（BI_SECURITY_DATASOURCE_KEY、BI_TIANDITU_TOKEN、BI_RESOURCE_*），
//     由 `env` 标签锁定，其余按 `BI_<路径大写下划线>` 生成；
//   - 配置校验收敛到 Validate()，由装配期调用（引导模式下跳过，见 internal/modules/platform.go）。
package config

import (
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/samber/do"
	adminsso "kama/backend/pkg/adminserver/builtin/sso"
)

// datasourceKeyHexChars AES-256 密钥的 hex 长度。
const datasourceKeyHexChars = 64

// Config 是 BI 业务配置段集合。
type Config struct {
	Security Security    `yaml:"security"`
	Query    Query       `yaml:"query"`
	Map      MapCfg      `yaml:"map"`
	License  LicenseCfg  `yaml:"license"`
	Resource ResourceCfg `yaml:"resource"`
	SSO      SSOCfg      `yaml:"sso"`
}

// Security 数据源口令加密（AES-256-GCM）。
type Security struct {
	// DatasourceKey 必须是 64 位 hex（32 字节）。
	DatasourceKey string `yaml:"datasourceKey" env:"SECURITY_DATASOURCE_KEY"`
}

// Query 外部数据源取数策略（driver.Manager 与 QueryService 消费）。
type Query struct {
	MaxRows     int `yaml:"maxRows"`
	HardMaxRows int `yaml:"hardMaxRows"`
	TimeoutSec  int `yaml:"timeoutSec"`
	CacheTTLSec int `yaml:"cacheTTLSec"`
	PoolIdleMin int `yaml:"poolIdleMin"`
}

// MapCfg 地图服务（天地图）。
type MapCfg struct {
	TiandituToken string `yaml:"tiandituToken" env:"TIANDITU_TOKEN"`
}

// LicenseCfg 授权验签：公钥为空时只认数据库里 `license.publicKey` 的值。
type LicenseCfg struct {
	PublicKey string `yaml:"publicKey"`
	// PublicKeys 附加验签公钥清单（base64，轮换归档旧钥）：与主公钥一起逐把验签，
	// 旧钥授权在轮换重叠期不中断（P3-2）。DB 设置 license.publicKeys 存在时以 DB 为准。
	PublicKeys []string `yaml:"publicKeys"`
	// QuotaShadow 配额预设合并的回滚开关：默认 false = 强制合并（载荷 quotas 为覆盖值、
	// 缺失键跟随版本预设）；true = 影子模式（旧行为：载荷原样、缺失键不限，只记差异日志）。
	// 存量授权切强制后撞限时置 true 回滚，不回退代码（DEV-PLAN §5.3）。
	QuotaShadow bool `yaml:"quotaShadow" env:"LICENSE_QUOTA_SHADOW"`
	// QuotaDegraded 配额门禁故障应急开关：默认 false = fail-closed（注册表/计数异常时
	// 拒绝创建）；true = degraded 放行并返回 X-Admin-Quota-Status: degraded 头。
	// 仅现场计数故障应急时开启，恢复后立即关闭（决策 D5）。
	QuotaDegraded bool `yaml:"quotaDegraded" env:"LICENSE_QUOTA_DEGRADED"`
	// FingerprintEnforce 机器指纹校验模式（决策 D1）：默认 false = 宽限模式
	// （指纹不匹配/授权未绑定指纹只告警、状态页明示，不拒绝，存量授权收集指纹重签）；
	// true = 强制模式（不匹配与空指纹一律拒绝授权，导入预检同样拒绝）。
	// 命名取义使零值落在宽限侧：升级不改配置不会突然锁死存量授权。
	FingerprintEnforce bool `yaml:"fingerprintEnforce" env:"LICENSE_FINGERPRINT_ENFORCE"`
	// ExpiryGraceDays 过期宽限天数（决策 D8=C）：默认 30，宽限内授权仍有效并告警，
	// 宽限后门禁与投放通道同步 403；0 = 无宽限（过期即拒绝）。
	ExpiryGraceDays int `yaml:"expiryGraceDays" env:"LICENSE_EXPIRY_GRACE_DAYS"`
}

// ResourceCfg 资源文件（缩略图、图片、视频）落盘与大小上限。
type ResourceCfg struct {
	Dir        string `yaml:"dir" env:"RESOURCE_DIR"`
	MaxImageMB int    `yaml:"maxImageMB" env:"RESOURCE_MAX_IMAGE_MB"`
	MaxMediaMB int    `yaml:"maxMediaMB" env:"RESOURCE_MAX_MEDIA_MB"`
}

// SSOCfg 是 BI 作为 OIDC Client 的宿主配置。共享 Module 负责协议校验、
// PKCE/state/nonce/ticket 生命周期与本地 JWT 兑换；这里只声明宿主可配置项。
// 复杂 map 不支持环境变量注入时仍可由 YAML 配置，默认不启用且不自动开户。
type SSOCfg struct {
	Enabled          bool                  `yaml:"enabled" env:"SSO_ENABLED"`
	ProviderID       string                `yaml:"providerID" env:"SSO_PROVIDER_ID"`
	ProviderName     string                `yaml:"providerName" env:"SSO_PROVIDER_NAME"`
	Issuer           string                `yaml:"issuer" env:"SSO_ISSUER"`
	DiscoveryURL     string                `yaml:"discoveryURL" env:"SSO_DISCOVERY_URL"`
	ClientID         string                `yaml:"clientID" env:"SSO_CLIENT_ID"`
	ClientSecret     string                `yaml:"clientSecret" env:"SSO_CLIENT_SECRET"`
	RedirectURI      string                `yaml:"redirectURI" env:"SSO_REDIRECT_URI"`
	Scopes           []string              `yaml:"scopes" env:"SSO_SCOPES"`
	AllowedOrigins   []string              `yaml:"allowedOrigins" env:"SSO_ALLOWED_ORIGINS"`
	AutoProvision    bool                  `yaml:"autoProvision" env:"SSO_AUTO_PROVISION"`
	DefaultRoleCodes []string              `yaml:"defaultRoleCodes" env:"SSO_DEFAULT_ROLE_CODES"`
	GroupRoleMapping map[string]string     `yaml:"groupRoleMapping"`
	ClaimMapping     adminsso.ClaimMapping `yaml:"claimMapping"`
}

// Default 返回一份可直接跑通的配置；框架 LoadHost 会先铺底再叠加 yaml 与环境变量。
func Default() *Config {
	return &Config{
		Query: Query{
			MaxRows: 1000, HardMaxRows: 10000, TimeoutSec: 10, PoolIdleMin: 5,
		},
		Map: MapCfg{
			TiandituToken: "8a1e2f759600e236a2222272e023b477", // 默认公开开发者演示 Token
		},
		License: LicenseCfg{ExpiryGraceDays: 30},
		Resource: ResourceCfg{
			Dir:        "data/uploads/asset",
			MaxImageMB: 10,
			MaxMediaMB: 200,
		},
		SSO: SSOCfg{
			Enabled:        false,
			ProviderID:     "base",
			ProviderName:   "Base",
			Issuer:         "http://127.0.0.1:7802",
			ClientID:       "bi",
			RedirectURI:    "http://127.0.0.1:5181/api/auth/sso/base/callback",
			Scopes:         []string{"openid", "profile", "email"},
			AllowedOrigins: []string{"http://127.0.0.1:5181", "http://127.0.0.1:4181"},
			AutoProvision:  false,
		},
	}
}

// SSOModuleConfig converts the BI host segment to the shared AdminServer SSO module configuration.
// Keeping this translation in the host config package makes registration explicit in main.go and
// prevents an IdP token or publish token from becoming a business API credential.
func (c *Config) SSOModuleConfig() adminsso.Config {
	return adminsso.Config{
		Enabled:          c.SSO.Enabled,
		ProviderID:       c.SSO.ProviderID,
		ProviderName:     c.SSO.ProviderName,
		Issuer:           c.SSO.Issuer,
		DiscoveryURL:     c.SSO.DiscoveryURL,
		ClientID:         c.SSO.ClientID,
		ClientSecret:     c.SSO.ClientSecret,
		RedirectURI:      c.SSO.RedirectURI,
		Scopes:           append([]string(nil), c.SSO.Scopes...),
		AllowedOrigins:   append([]string(nil), c.SSO.AllowedOrigins...),
		AutoProvision:    c.SSO.AutoProvision,
		DefaultRoleCodes: append([]string(nil), c.SSO.DefaultRoleCodes...),
		GroupRoleMapping: c.SSO.GroupRoleMapping,
		ClaimMapping:     c.SSO.ClaimMapping,
	}
}

// 为什么不按类型名注册：samber/do 的服务名取自 fmt.Sprintf("%T")，只带包名、不带导入路径，
// 于是 *bi/internal/config.Config 与框架自有的 *adminserver/config.Config 会撞成同一个
// "*config.Config"（重复登记直接 panic）。命名服务把两者彻底分开。
const HostConfigService = "bi.hostConfig"

// BindHostConfig 把业务配置段以命名服务登记进 DI 容器（adminserver.HostConfigBinder）。
//
// 不能省：框架侧只拿到 any，do.ProvideValue 的服务名由**静态类型参数**决定，
// 框架代劳只会注册成 interface{}，业务模块取不到值；模块侧统一走 hostConfig() 助手。
func (c *Config) BindHostConfig(i *do.Injector) error {
	do.ProvideNamedValue(i, HostConfigService, c)
	return nil
}

// Validate 校验 BI 业务配置段。返回的 error 直接面向运维，需含修复动作。
func (c *Config) Validate() error {
	var missing []string

	if err := c.validateDatasourceKey(); err != nil {
		missing = append(missing, err.Error())
	}
	if c.License.ExpiryGraceDays < 0 || c.License.ExpiryGraceDays > 365 {
		missing = append(missing, fmt.Sprintf("license.expiryGraceDays=%d 必须在 0-365 天", c.License.ExpiryGraceDays))
	}
	if c.Query.MaxRows <= 0 || c.Query.HardMaxRows < c.Query.MaxRows {
		missing = append(missing, fmt.Sprintf(
			"query.maxRows=%d 必须为正且 query.hardMaxRows=%d 不小于它", c.Query.MaxRows, c.Query.HardMaxRows))
	}
	if c.Query.TimeoutSec <= 0 || c.Query.TimeoutSec > 600 {
		missing = append(missing, fmt.Sprintf("query.timeoutSec=%d 必须在 1-600 秒", c.Query.TimeoutSec))
	}
	if c.Query.CacheTTLSec < 0 {
		missing = append(missing, "query.cacheTTLSec 不能为负（0 表示不缓存）")
	}
	if c.Query.PoolIdleMin < 0 {
		missing = append(missing, "query.poolIdleMin 不能为负")
	}
	if strings.TrimSpace(c.Resource.Dir) == "" {
		missing = append(missing, "resource.dir 不能为空")
	}
	if c.Resource.MaxImageMB <= 0 || c.Resource.MaxMediaMB <= 0 {
		missing = append(missing, "resource.maxImageMB / resource.maxMediaMB 必须为正（MB）")
	}

	if len(missing) > 0 {
		return fmt.Errorf("%s", strings.Join(missing, "；"))
	}
	return nil
}

// AeadKey 解码数据源口令密钥；仅在 Validate 通过后调用。
func (c *Config) AeadKey() ([]byte, error) {
	raw, err := hex.DecodeString(strings.TrimSpace(c.Security.DatasourceKey))
	if err != nil {
		return nil, fmt.Errorf("security.datasourceKey 不是合法 hex: %w", err)
	}
	if len(raw) != 32 {
		return nil, fmt.Errorf("security.datasourceKey 解码后必须为 32 字节，当前 %d 字节", len(raw))
	}
	return raw, nil
}

// AES-256 要求密钥恰为 32 字节，即配置里必须是 64 位 hex 字符串。
func (c *Config) validateDatasourceKey() error {
	key := strings.TrimSpace(c.Security.DatasourceKey)
	if key == "" {
		return fmt.Errorf("security.datasourceKey 不能为空（生产环境请用 BI_SECURITY_DATASOURCE_KEY 注入）")
	}
	if len(key) != datasourceKeyHexChars {
		return fmt.Errorf("security.datasourceKey 必须是 %d 位 hex 字符串（AES-256 需要 32 字节），当前 %d 位",
			datasourceKeyHexChars, len(key))
	}
	if _, err := c.AeadKey(); err != nil {
		return err
	}
	return nil
}
