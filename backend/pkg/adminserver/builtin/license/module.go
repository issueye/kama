package license

import (
	"fmt"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/builtin/setting"
	"kama/backend/pkg/adminserver/feature"
	"kama/backend/pkg/quota"
	"github.com/samber/do"
	"gorm.io/gorm"
)

// Module 是显式 opt-in 的 AdminServer 产品授权模块。
type Module struct {
	config Config
}

// NewModule 构造模块。配置错误在 RegisterDI 阶段返回，便于应用启动即失败。
func NewModule(config Config) *Module {
	return &Module{config: config}
}

func (m *Module) Name() string { return "license" }

func (m *Module) Models() []any { return nil }

func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	// 优先采用宿主 HostConfig Binder 已按准确类型登记的值；否则登记本模块持有的配置。
	if existing, err := do.Invoke[*Config](i); err == nil && existing != nil {
		m.config = *existing
	} else {
		do.ProvideValue(i, &m.config)
	}
	normalized, err := m.config.normalized()
	if err != nil {
		return err
	}
	m.config = normalized

	features, featureErr := do.Invoke[*feature.Manager](i)
	if featureErr != nil {
		return fmt.Errorf("adminserver/license: feature manager is required: %w", featureErr)
	}
	if !m.config.Enabled {
		// disabled 模块仍可作为 DB-only 特性 checker 使用，但绝不提供产品 LicenseProvider
		// 或 API Guard，现有 auth 链路完全不变。
		if _, err := do.Invoke[EntitlementChecker](i); err != nil {
			do.ProvideValue(i, NewEntitlementChecker(features, nil))
		}
		return nil
	}

	store, storeErr := do.Invoke[*setting.Repository](i)
	if storeErr != nil {
		return fmt.Errorf("adminserver/license: setting repository is required: %w", storeErr)
	}
	service, err := NewService(m.config, store)
	if err != nil {
		return err
	}
	dbProvider := m.config.Feature.DBProvider
	if dbProvider == nil {
		dbProvider = features
	}
	checker := NewEntitlementChecker(dbProvider, service)

	do.ProvideValue(i, service)
	do.ProvideValue(i, LicenseProvider(service))
	do.ProvideValue(i, EntitlementChecker(checker))
	do.ProvideValue(i, quota.QuotaChecker(service))

	var logger *audit.Repository
	if value, invokeErr := do.Invoke[*audit.Repository](i); invokeErr == nil {
		logger = value
	}
	do.ProvideValue(i, NewHandler(service, logger))
	return nil
}

func (m *Module) RegisterRoutes(public *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm func(codes ...string) gin.HandlerFunc) {
	if !m.config.Enabled {
		return
	}
	handler := func() *Handler { return do.MustInvoke[*Handler](i) }
	public.GET("/license/status", func(c *gin.Context) { handler().Status(c) })
	public.GET("/license/fingerprint", func(c *gin.Context) { handler().Fingerprint(c) })
	public.GET("/license/public-key", func(c *gin.Context) { handler().PublicKey(c) })
	public.POST("/license/import", func(c *gin.Context) { handler().Import(c) })
}

// GuardAPI 实现 AdminServer.APIGuard：授权与配额链路先于 auth middleware 挂载。
func (m *Module) GuardAPI(i *do.Injector) []gin.HandlerFunc {
	if !m.config.Enabled {
		return nil
	}
	return APIGuard(do.MustInvoke[*LicenseService](i))
}

func (m *Module) Seeds(db *gorm.DB) error { return nil }
