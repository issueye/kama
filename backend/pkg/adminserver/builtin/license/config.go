// Package license 提供 AdminServer 宿主的可复用产品授权模块。
// 验签与注册表规则复用 backend/pkg/license；本包只负责宿主存储、缓存、API 门禁、
// 配额接入和 DB/License 特性组合，不持有任何签发私钥。
package license

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"path"
	"sort"
	"strings"
	"time"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/quota"
	"github.com/samber/do"
)

const (
	defaultTokenSettingKey     = "license.token"
	defaultPublicKeySettingKey = "license.publicKey"
	defaultCacheTTL            = 60 * time.Second
)

// SettingStore 是授权模块所需的最小 sys_setting 仓储能力。
// builtin/setting.Repository 原生满足该接口；测试和特殊宿主也可提供等价实现。
type SettingStore interface {
	GetByKey(ctx context.Context, key string) (*entity.SysSetting, error)
	SaveMap(ctx context.Context, values map[string]string) error
}

// FeatureProvider 是 DB 特性开关来源。feature.Manager 原生满足该接口。
type FeatureProvider interface {
	IsEnabled(name string) bool
}

// LicenseProvider 是统一授权状态来源。
type LicenseProvider interface {
	GetStatus(ctx context.Context) (*LicenseStatus, error)
}

// ResourceCounter 由宿主实现，把某个 quota key 映射到真实资源计数。
type ResourceCounter interface {
	Count(ctx context.Context, quotaKey string) (int64, error)
}

// ResourceCounterFunc 让普通函数可作为 ResourceCounter 使用。
type ResourceCounterFunc func(ctx context.Context, quotaKey string) (int64, error)

func (f ResourceCounterFunc) Count(ctx context.Context, quotaKey string) (int64, error) {
	return f(ctx, quotaKey)
}

// FeatureConfig 允许宿主替换 DB 特性来源。正式启用授权模块时，License 来源始终是
// 本模块的 LicenseService，不允许配置替换后形成授权绕过。
type FeatureConfig struct {
	DBProvider FeatureProvider
}

// Config 是 builtin/license 的显式 opt-in 配置。Enabled 缺省为 false，关闭时模块
// 不提供授权 Guard、不注册授权 API，也不会改变现有 auth 行为。
type Config struct {
	Enabled            bool            `json:"enabled" yaml:"enabled"`
	SystemCode         string          `json:"systemCode" yaml:"systemCode"`
	RegistryJSON       string          `json:"registryJSON,omitempty" yaml:"registryJSON,omitempty"`
	RegistryRawMessage json.RawMessage `json:"registryRawMessage,omitempty" yaml:"registryRawMessage,omitempty"`

	TokenSettingKey     string `json:"tokenSettingKey,omitempty" yaml:"tokenSettingKey,omitempty"`
	PublicKeySettingKey string `json:"publicKeySettingKey,omitempty" yaml:"publicKeySettingKey,omitempty"`
	// PublicKey 是可选的 Ed25519 公钥（标准 base64，32 字节）。DB 中配置的公钥优先。
	PublicKey string `json:"publicKey,omitempty" yaml:"publicKey,omitempty"`

	CacheTTL                 time.Duration `json:"cacheTTL,omitempty" yaml:"cacheTTL,omitempty"`
	AllowUnsignedDevelopment bool          `json:"allowUnsignedDevelopment,omitempty" yaml:"allowUnsignedDevelopment,omitempty"`
	DevelopmentEdition       string        `json:"developmentEdition,omitempty" yaml:"developmentEdition,omitempty"`
	PublicPathPatterns       []string      `json:"publicPathPatterns,omitempty" yaml:"publicPathPatterns,omitempty"`
	Feature                  FeatureConfig `json:"-" yaml:"-"`
	// ResourceCounters 必须覆盖注册表 quotaResources 使用的每个 quotaKey。
	ResourceCounters   map[string]ResourceCounter `json:"-" yaml:"-"`
	QuotaFailurePolicy quota.FailurePolicy        `json:"quotaFailurePolicy,omitempty" yaml:"quotaFailurePolicy,omitempty"`

	// 以下字段供测试与特殊宿主注入；生产默认使用 time.Now 与进程内机器指纹。
	Now func() time.Time `json:"-" yaml:"-"`
}

// BindHostConfig 让 Config 可直接作为 Options.HostConfig 注入，并按 *Config 的准确
// 静态类型登记到 DI。包含 Config 字段的宿主配置应由宿主 Binder 显式登记该字段。
func (c *Config) BindHostConfig(i *do.Injector) error {
	if c == nil || i == nil {
		return fmt.Errorf("adminserver/license: host config and injector are required")
	}
	do.ProvideValue(i, c)
	return nil
}

func (c Config) normalized() (Config, error) {
	c.SystemCode = strings.TrimSpace(c.SystemCode)
	c.TokenSettingKey = strings.TrimSpace(c.TokenSettingKey)
	c.PublicKeySettingKey = strings.TrimSpace(c.PublicKeySettingKey)
	if c.TokenSettingKey == "" {
		c.TokenSettingKey = defaultTokenSettingKey
	}
	if c.PublicKeySettingKey == "" {
		c.PublicKeySettingKey = defaultPublicKeySettingKey
	}
	if c.CacheTTL == 0 {
		c.CacheTTL = defaultCacheTTL
	}
	if c.CacheTTL < 0 {
		return Config{}, fmt.Errorf("adminserver/license: cacheTTL must not be negative")
	}
	if c.QuotaFailurePolicy == "" {
		c.QuotaFailurePolicy = quota.FailurePolicyFailClosed
	}
	if c.QuotaFailurePolicy != quota.FailurePolicyFailClosed && c.QuotaFailurePolicy != quota.FailurePolicyDegraded {
		return Config{}, fmt.Errorf("adminserver/license: unsupported quota failure policy %q", c.QuotaFailurePolicy)
	}
	if !c.Enabled {
		return c, nil
	}
	if c.SystemCode == "" {
		return Config{}, fmt.Errorf("adminserver/license: systemCode is required when enabled")
	}
	raw, registry, err := parseConfigRegistry(c)
	if err != nil {
		return Config{}, err
	}
	c.RegistryJSON = string(raw)
	c.RegistryRawMessage = nil
	if registry.System != "*" && registry.System != c.SystemCode {
		return Config{}, fmt.Errorf("adminserver/license: systemCode %q does not match registry system %q", c.SystemCode, registry.System)
	}
	if c.DevelopmentEdition == "" {
		c.DevelopmentEdition = "free"
	}
	if _, ok := registry.Edition(c.DevelopmentEdition); !ok {
		return Config{}, fmt.Errorf("adminserver/license: development edition %q is not in registry", c.DevelopmentEdition)
	}
	if c.PublicKey != "" {
		if _, err := decodePublicKey(c.PublicKey); err != nil {
			return Config{}, fmt.Errorf("adminserver/license: invalid configured public key: %w", err)
		}
	}
	patterns, err := normalizePatterns(c.PublicPathPatterns)
	if err != nil {
		return Config{}, err
	}
	c.PublicPathPatterns = patterns
	if c.Now == nil {
		c.Now = time.Now
	}
	return c, nil
}

func parseConfigRegistry(c Config) ([]byte, *quota.Registry, error) {
	hasString := strings.TrimSpace(c.RegistryJSON) != ""
	hasRaw := len(c.RegistryRawMessage) != 0
	if hasString == hasRaw {
		return nil, nil, fmt.Errorf("adminserver/license: exactly one of registryJSON and registryRawMessage is required")
	}
	raw := c.RegistryRawMessage
	if hasString {
		raw = []byte(c.RegistryJSON)
	}
	registry, err := quota.ParseRegistry(raw)
	if err != nil {
		return nil, nil, fmt.Errorf("adminserver/license: invalid registry: %w", err)
	}
	return raw, registry, nil
}

func decodePublicKey(value string) (ed25519.PublicKey, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(value))
	if err != nil {
		return nil, fmt.Errorf("public key is not standard base64")
	}
	if len(raw) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("public key length is %d bytes, want %d", len(raw), ed25519.PublicKeySize)
	}
	return ed25519.PublicKey(raw), nil
}

func normalizePatterns(configured []string) ([]string, error) {
	// 无论宿主如何配置，认证、授权管理、初始化向导与探活都必须保持可达。
	required := []string{"/api/auth/**", "/api/auth", "/api/license/**", "/api/license", "/api/setup/**", "/api/setup", "/healthz"}
	seen := make(map[string]struct{}, len(required)+len(configured))
	out := make([]string, 0, len(required)+len(configured))
	for _, pattern := range append(required, configured...) {
		pattern = strings.TrimSpace(pattern)
		if pattern == "" {
			continue
		}
		if !strings.HasPrefix(pattern, "/") || strings.ContainsAny(pattern, "?#") {
			return nil, fmt.Errorf("adminserver/license: public path pattern %q must be an absolute path", pattern)
		}
		if _, err := path.Match(pattern, "/api/example"); err != nil {
			return nil, fmt.Errorf("adminserver/license: invalid public path pattern %q: %w", pattern, err)
		}
		if _, exists := seen[pattern]; exists {
			continue
		}
		seen[pattern] = struct{}{}
		out = append(out, pattern)
	}
	sort.Strings(out)
	return out, nil
}

func isPublicPath(pathname string, patterns []string) bool {
	// 用 clean 后的路径匹配，避免 /api/auth/../business 借前缀规则绕过。
	cleanPath := path.Clean(pathname)
	for _, pattern := range patterns {
		if strings.HasSuffix(pattern, "/**") {
			if strings.HasPrefix(cleanPath, strings.TrimSuffix(pattern, "**")) {
				return true
			}
			continue
		}
		if matched, err := path.Match(pattern, cleanPath); err == nil && matched {
			return true
		}
	}
	return false
}
