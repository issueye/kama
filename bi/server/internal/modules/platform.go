package modules

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"

	"bi/internal/driver"
	"bi/internal/handler"
	"bi/internal/migrator"
	"bi/internal/repository"
	"bi/internal/script"
	"bi/internal/service"
	"bi/internal/static"
	transporthttp "bi/internal/transport/http"
	"bi/internal/transport/http/middleware"

	"kama/backend/pkg/adminserver"
	adminaudit "kama/backend/pkg/adminserver/builtin/audit"
	adminrbac "kama/backend/pkg/adminserver/builtin/rbac"
	adminsetting "kama/backend/pkg/adminserver/builtin/setting"
	adminconfig "kama/backend/pkg/adminserver/config"
	admindi "kama/backend/pkg/adminserver/di"
	adminmiddleware "kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/cryptox"
	"kama/backend/pkg/logx"
	"kama/backend/pkg/quota"
	"kama/backend/pkg/tokenx"
)

// platformModule 是 BI 的平台域模块：授权、配额、地图、平台设置，以及域间共享的基础设施
// （口令加解密、外部数据源连接池、脚本引擎）。它还向框架贡献 /api 全局门禁。
type platformModule struct {
	// counters 是配额计数函数表，首次守卫请求时装配（此时各业务模块的仓储都已就绪）。
	countersOnce sync.Once
	counters     map[string]func(context.Context) (int64, error)
	// seedDemoUsers 来自框架配置 database.seedDemoUsers（RegisterDI 时捕获，Seeds 时使用）。
	seedDemoUsers bool
	// quotaDegraded 来自宿主配置 license.quotaDegraded（RegisterDI 时捕获，GuardAPI 时使用）。
	quotaDegraded bool
}

// NewPlatformModule 创建平台域模块。
func NewPlatformModule() adminserver.Module { return &platformModule{} }

func (m *platformModule) Name() string { return "platform" }

// Models 平台域不新增表：授权与平台设置都存在框架的 sys_setting 里。
func (m *platformModule) Models() []any { return nil }

func (m *platformModule) RegisterDI(i *do.Injector, db *gorm.DB) error {
	cfg, err := hostConfig(i)
	if err != nil {
		return fmt.Errorf("platform: 宿主配置段缺失（Options.HostConfig 未设置）: %w", err)
	}
	m.quotaDegraded = cfg.License.QuotaDegraded
	if m.quotaDegraded {
		logx.L().Warn("配额门禁 degraded 应急开关已开启：计数异常时放行创建，恢复后请关闭 license.quotaDegraded")
	}
	if cfg.License.FingerprintEnforce {
		logx.L().Warn("机器指纹强制模式已开启：指纹不匹配或未绑定指纹的授权将被拒绝（license.fingerprintEnforce）")
	}
	// 引导模式（空库、未配置 database.driver）下只跑向导，此时业务配置尚未就位，
	// 跳过校验以免把初始化向导挡在门外；正常模式一律快速失败。
	if fwCfg, fwErr := do.Invoke[*adminconfig.Config](i); fwErr == nil && fwCfg != nil {
		m.seedDemoUsers = fwCfg.Database.SeedDemoUsers
		if !fwCfg.Bootstrap() {
			if err := cfg.Validate(); err != nil {
				return fmt.Errorf("platform: %w", err)
			}
		}
	}

	// 数据源口令加解密（AES-256-GCM）：构造失败即启动失败，避免运行期才暴露密钥问题。
	do.Provide(i, func(*do.Injector) (*cryptox.Aead, error) {
		return cryptox.NewAead(cfg.Security.DatasourceKey)
	})

	// 注册文件（license-registry.json）：配额门禁与授权服务共享。
	// 解析失败降级为 nil —— 服务照常启动；强制合并模式下授权将不可用（fail-closed），
	// 影子模式下不启用配额限制。内嵌文件解析失败属构建期缺陷，应立即修复而非长期降级。
	do.Provide(i, func(*do.Injector) (*quota.Registry, error) {
		reg, err := quota.ParseRegistry(static.RegistryJSON())
		if err != nil {
			logx.L().Warn("license-registry.json 解析失败，配额预设无法合并", "error", err)
			return nil, nil
		}
		return reg, nil
	})

	// 外部业务数据源连接池：懒建连接、janitor 回收，进程退出时逆序释放。
	do.Provide(i, func(inj *do.Injector) (*driver.Manager, error) {
		mgr := driver.NewManager(cfg)
		admindi.RegisterShutdown(inj, mgr.CloseAll)
		return mgr, nil
	})

	// 数据集脚本引擎（goja 沙箱）。
	do.Provide(i, func(*do.Injector) (*script.Engine, error) { return script.NewEngine(), nil })

	// 平台域的设置读写句柄：由框架内置 setting 模块的仓储实现
	// （sys_setting 的唯一 owner 是框架，BI 只按窄接口消费）。
	do.Provide(i, func(inj *do.Injector) (service.SettingStore, error) {
		return do.MustInvoke[*adminsetting.Repository](inj), nil
	})

	// 授权服务：验签、指纹与状态缓存。
	do.Provide(i, func(inj *do.Injector) (*service.LicenseService, error) {
		system := ""
		if reg, _ := do.Invoke[*quota.Registry](inj); reg != nil {
			system = reg.System
		}
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		reg, _ := do.Invoke[*quota.Registry](inj)
		return service.NewLicenseService(
			do.MustInvoke[service.SettingStore](inj),
			cfg.License.PublicKey,
			system,
			auditRepo,
			reg,
			cfg.License.QuotaShadow,
			cfg.License.FingerprintEnforce,
			service.WithAdditionalPublicKeys(cfg.License.PublicKeys),
			service.WithExpiryGraceDays(cfg.License.ExpiryGraceDays),
		), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.PlatformSettings, error) {
		return service.NewPlatformSettings(do.MustInvoke[service.SettingStore](inj)), nil
	})

	do.Provide(i, func(inj *do.Injector) (*handler.LicenseHandler, error) {
		return handler.NewLicenseHandler(do.MustInvoke[*service.LicenseService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.MapService, error) {
		return service.NewMapService(cfg, do.MustInvoke[service.SettingStore](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.MapHandler, error) {
		return handler.NewMapHandler(do.MustInvoke[*service.MapService](inj)), nil
	})

	return nil
}

func (m *platformModule) RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	transporthttp.RegisterPlatformRoutes(public, protected, i, perm)
}

// Seeds 写入 BI 的业务权限目录与平台设置菜单；演示账号仅 seedDemoUsers 开启时播种。
func (m *platformModule) Seeds(db *gorm.DB) error {
	return migrator.SeedBusinessRbac(db, m.seedDemoUsers)
}

// GuardAPI 向框架贡献 /api 全局门禁：授权门禁 + 配额门禁。
//
// 两者的共同前提是「不隶属任何业务模块、却必须覆盖全部接口」：
//   - 授权门禁：无有效授权时拦截非白名单请求，并把生效配额挂到请求上下文（列表按配额裁剪）；
//   - 配额门禁：按注册文件的 quotaResources 拦截创建类请求（POST/PUT），业务零侵入。
//
// 挂在框架的 /api 组上（早于鉴权中间件），因此框架内置路由同样受控。
//
// 配额门禁 fail-closed（决策 D5）：注册表/计数异常默认拒绝创建，
// 仅 license.quotaDegraded 显式开启时 degraded 放行。两层前置跳过：
//   - 白名单路径跳过：登录/导入授权/投放等自救通道不能被计数故障锁死；
//   - 未登录（无有效 access token）跳过计数：门禁在鉴权前执行，
//     未登录探测不得拿到配额上限/用量信息，统一由鉴权中间件回 401。
func (m *platformModule) GuardAPI(i *do.Injector) []gin.HandlerFunc {
	licenseSvc := do.MustInvoke[*service.LicenseService](i)
	registry, _ := do.Invoke[*quota.Registry](i)
	policy := quota.FailurePolicyFailClosed
	if m.quotaDegraded {
		policy = quota.FailurePolicyDegraded
	}
	quotaGate := quota.MiddlewareWithOptions(licenseSvc, registry, m.quotaCounters(i), quota.MiddlewareOptions{
		FailurePolicy: policy,
	})
	tokenMgr, _ := do.Invoke[*tokenx.Manager[uint]](i)
	return []gin.HandlerFunc{
		middleware.License(licenseSvc),
		quotaGateAfterAuthProbe(quotaGate, tokenMgr),
	}
}

// quotaGateAfterAuthProbe 给配额门禁加白名单与未登录跳过。
// tokenMgr 缺失（框架不变量被破坏）时不跳过未登录，宁可保留旧探测面也不放行配额。
func quotaGateAfterAuthProbe(gate gin.HandlerFunc, tokenMgr *tokenx.Manager[uint]) gin.HandlerFunc {
	return func(c *gin.Context) {
		for _, prefix := range middleware.LicenseWhitelist {
			if strings.HasPrefix(c.Request.URL.Path, prefix) {
				c.Next()
				return
			}
		}
		if tokenMgr != nil {
			raw, ok := adminmiddleware.BearerToken(c)
			if !ok {
				c.Next() // 未登录：不计数、不泄露配额，鉴权中间件统一回 401
				return
			}
			if _, err := tokenMgr.Parse(raw); err != nil {
				c.Next() // 令牌无效/过期：同未登录处理
				return
			}
		}
		gate(c)
	}
}

// quotaCounters 装配注册文件中 7 个配额键的计数函数（各业务仓储 CountAll/List）。
// 各系统的计数映射集中在此处：新增受配额资源时同步注册文件 + 本函数。
// 缺失的仓储（未注册该模块）不登记计数函数，门禁按 fail-closed 拒绝该资源创建
// （degraded 开关开启时才放行）。
func (m *platformModule) quotaCounters(i *do.Injector) map[string]func(context.Context) (int64, error) {
	m.countersOnce.Do(func() {
		out := make(map[string]func(context.Context) (int64, error), 7)
		register := func(key string, repo any) {
			if ca, ok := repo.(interface {
				CountAll(context.Context) (int64, error)
			}); ok {
				out[key] = ca.CountAll
			}
		}
		if repo, err := do.Invoke[*repository.ScreenRepo](i); err == nil {
			register("screen", repo)
		}
		if repo, err := do.Invoke[*repository.TemplateRepo](i); err == nil {
			register("template", repo)
		}
		if repo, err := do.Invoke[*repository.CompositeRepo](i); err == nil {
			register("composite", repo)
		}
		if repo, err := do.Invoke[*repository.DataSourceRepo](i); err == nil {
			register("datasource", repo)
		}
		if repo, err := do.Invoke[*repository.DatasetRepo](i); err == nil {
			register("dataset", repo)
		}
		// 成员数由框架的 RBAC 用户仓储统计（框架接管 sys_user 后的唯一 owner）。
		if repo, err := do.Invoke[*adminrbac.UserRepo](i); err == nil {
			out["member"] = repo.CountUsers
		}
		if repo, err := do.Invoke[*repository.AnnouncementRepo](i); err == nil {
			register("announcement", repo)
		}
		m.counters = out
	})
	return m.counters
}
