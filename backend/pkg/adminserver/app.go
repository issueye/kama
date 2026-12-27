package adminserver

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/builtin/auth"
	"kama/backend/pkg/adminserver/builtin/preference"
	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/builtin/setting"
	"kama/backend/pkg/adminserver/builtin/setup"
	"kama/backend/pkg/adminserver/config"
	"kama/backend/pkg/adminserver/dashboard"
	"kama/backend/pkg/adminserver/database"
	"kama/backend/pkg/adminserver/di"
	"kama/backend/pkg/adminserver/engine"
	"kama/backend/pkg/adminserver/feature"
	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/logx"
	"kama/backend/pkg/response"
	"kama/backend/pkg/tokenx"
)

// APIPrefix 是控制面接口的固定前缀。
//
// 前端 API 基础路径（http client 的 baseURL 默认值）与契约自检（contract 包）都以它为准，
// 避免"前端按 /api 拼、后端另挂一处"这类只在运行期才暴露的错位。
const APIPrefix = "/api"

// Application 是 AdminServer 框架微内核主结构体
type Application struct {
	opts             Options
	cfg              *config.Config
	logger           *slog.Logger
	injector         *do.Injector
	modules          []Module
	migrationReports map[string]any
	db               *gorm.DB
	server           *http.Server
	engine           *gin.Engine
}

// New 创建微内核应用实例，默认预置 6 大内置业务模块
func New(opts Options) *Application {
	opts.normalize()

	app := &Application{
		opts:    opts,
		modules: make([]Module, 0),
	}

	// 注册 6 大内置基础业务域模块
	app.RegisterModule(audit.NewModule())
	app.RegisterModule(setting.NewModule(opts.DefaultTitle))
	app.RegisterModule(preference.NewModule())
	app.RegisterModule(rbac.NewModule(rbac.Extensions{
		UserOrgUnitValidator: opts.UserOrgUnitValidator,
		PermissionScope:      opts.PermissionScope,
	}))
	app.RegisterModule(auth.NewModule())
	app.RegisterModule(setup.NewModule(opts.AutoRestart))

	return app
}

// RegisterModule 注册自定义业务模块插件
func (a *Application) RegisterModule(mod Module) *Application {
	if mod != nil {
		a.modules = append(a.modules, mod)
	}
	return a
}

// dashboardContributors 收集所有实现了 dashboard.Contributor 的已注册模块。
//
// 工作台只统计框架数据，业务统计与最新列表由业务模块按需贡献；收集顺序即注册顺序
// （内置模块先于业务模块），同一字段先到先得。返回非 nil 空切片，便于容器始终可取值。
func (a *Application) dashboardContributors() []dashboard.Contributor {
	list := make([]dashboard.Contributor, 0, len(a.modules))
	for _, mod := range a.modules {
		if contributor, ok := mod.(dashboard.Contributor); ok {
			list = append(list, contributor)
		}
	}
	return list
}

// Config 获取加载后的配置实例
func (a *Application) Config() *config.Config {
	return a.cfg
}

// DB 获取当前元数据库实例
func (a *Application) DB() *gorm.DB {
	return a.db
}

// Injector 获取依赖注入容器实例
func (a *Application) Injector() *do.Injector {
	return a.injector
}

// Engine 获取 Gin 引擎实例
func (a *Application) Engine() *gin.Engine {
	return a.engine
}

// MigrationReports 返回启动期各模块生成的数据迁移报告副本。
func (a *Application) MigrationReports() map[string]any {
	out := make(map[string]any, len(a.migrationReports))
	for name, report := range a.migrationReports {
		out[name] = report
	}
	return out
}

// Feature 获取特性管理器实例
func (a *Application) Feature() *feature.Manager {
	if a.injector == nil {
		return nil
	}
	mgr, _ := do.Invoke[*feature.Manager](a.injector)
	return mgr
}

// Build 完成配置加载、数据库建立、DI 组装、数据迁移建表与路由注册
func (a *Application) Build() error {
	// 1. 加载配置
	cfg, err := config.LoadWithExtension(a.opts.ConfigPath, a.opts.EnvPrefix, a.opts.HostConfig)
	if err != nil {
		return fmt.Errorf("adminserver: load config failed: %w", err)
	}
	a.cfg = cfg

	// 2. 初始化结构化日志
	a.logger = logx.Setup(cfg.Log.Level, cfg.Log.Format)
	for _, warning := range cfg.Warnings() {
		a.logger.Warn("配置风险", "warning", warning)
	}
	a.logger.Info("AdminServer 准备就绪",
		"app", a.opts.AppName,
		"envPrefix", a.opts.EnvPrefix,
		"driver", cfg.Database.Driver,
		"bootstrap", cfg.Bootstrap(),
	)

	// 3. 打开数据库（引导模式下为内存 SQLite）
	db, err := database.OpenDB(cfg.Database, cfg.IsSQLite())
	if err != nil {
		return fmt.Errorf("adminserver: open db failed: %w", err)
	}
	a.db = db

	// 4. 初始化 DI 容器与基础单例
	i := do.New()
	a.injector = i

	shutdownRegistry := &di.ShutdownRegistry{}
	do.ProvideValue(i, cfg)
	do.ProvideValue(i, shutdownRegistry)
	do.ProvideValue(i, db)

	tokenMgr := tokenx.NewManager[uint](
		cfg.Auth.JWTSecret,
		cfg.Auth.Issuer,
		time.Duration(cfg.Auth.AccessTTLMin)*time.Minute,
		time.Duration(cfg.Auth.RefreshTTLHour)*time.Hour,
	)
	do.ProvideValue(i, tokenMgr)

	featMgr := feature.NewManager(db)
	do.ProvideValue(i, featMgr)

	// 宿主业务配置段：由宿主以**准确类型**登记（见 HostConfigBinder 说明——框架侧
	// 只能拿到 any，代劳会把服务注册成 interface{}），业务模块再 do.MustInvoke 取用。
	// 同时保留 any 名下的注册：既有宿主若按 interface{} 取值，行为不变。
	if a.opts.HostConfig != nil {
		if binder, ok := a.opts.HostConfig.(HostConfigBinder); ok {
			if err := binder.BindHostConfig(i); err != nil {
				return fmt.Errorf("adminserver: bind host config failed: %w", err)
			}
		}
		do.ProvideValue(i, a.opts.HostConfig)
	}

	// 4.1 工作台业务贡献者：由实现了 dashboard.Contributor 的模块供给（此时模块已全部注册）
	do.ProvideValue(i, a.dashboardContributors())

	// 5. 调用各模块在 DI 容器中登记服务
	for _, mod := range a.modules {
		if err := mod.RegisterDI(i, db); err != nil {
			return fmt.Errorf("adminserver: module %s register DI failed: %w", mod.Name(), err)
		}
	}

	// 6. 搜集所有模块 Models 并执行 AutoMigrate
	allModels := make([]any, 0)
	for _, mod := range a.modules {
		if models := mod.Models(); len(models) > 0 {
			allModels = append(allModels, models...)
		}
	}
	if len(allModels) > 0 && (cfg.Database.AutoMigrate || cfg.Bootstrap()) {
		if err := db.AutoMigrate(allModels...); err != nil {
			return fmt.Errorf("adminserver: auto migrate failed: %w", err)
		}
	}

	// 7. 执行宿主数据迁移，再执行 Seeds 幂等数据初始化
	for _, mod := range a.modules {
		if migration, ok := mod.(MigrationReportable); ok {
			report, err := migration.Migrate(db)
			if err != nil {
				return fmt.Errorf("adminserver: module %s migrate failed: %w", mod.Name(), err)
			}
			if a.migrationReports == nil {
				a.migrationReports = make(map[string]any)
			}
			a.migrationReports[mod.Name()] = report
			a.logger.Info("宿主数据迁移完成", "module", mod.Name(), "report", report)
		}
	}
	if cfg.Database.Seed || cfg.Bootstrap() {
		for _, mod := range a.modules {
			if err := mod.Seeds(db); err != nil {
				return fmt.Errorf("adminserver: module %s seed failed: %w", mod.Name(), err)
			}
		}
	}
	// 无论是否执行 Seeds，启动时均全量加载生效参数至内存缓存
	_ = featMgr.LoadAll(context.Background())

	// 8. 构建 Gin Engine 与路由树
	gin.SetMode(engine.GinMode(cfg.Server.Mode))
	r := gin.New()
	r.HandleMethodNotAllowed = true
	// 不信任转发头：ClientIP 以 TCP 对端为准，审计 IP 不可被 X-Forwarded-For 伪造。
	_ = r.SetTrustedProxies(nil)
	r.Use(middleware.Recover())
	r.Use(middleware.RequestID())
	r.Use(middleware.AccessLog())
	r.Use(middleware.HostGuard(cfg.Server.AllowedHosts))
	r.Use(middleware.CORS(cfg.Cors))

	// 健康检查
	r.GET("/healthz", engine.HealthzHandler(db, cfg))

	// API 路由组。
	// 宿主模块提供的全局拦截器（授权门禁、配额门禁等）挂在组上，因此对全部 /api 路由生效，
	// 且先于下面的鉴权中间件执行——无授权时用户仍要能登录、能导入授权。
	apiGuards := a.apiGuards(i)
	apiPublic := r.Group(APIPrefix, apiGuards...)

	permCache := do.MustInvoke[*rbac.PermCache](i)
	authMiddleware := middleware.Auth(tokenMgr, permCache)
	if a.opts.AccessTokenVerifier != nil {
		authMiddleware = middleware.AuthWithVerifier(a.opts.AccessTokenVerifier, permCache)
	}
	if a.opts.MachineTokenFunc != nil {
		authMiddleware = middleware.MachineAuthFunc(a.opts.MachineTokenFunc, authMiddleware)
	} else if token := strings.TrimSpace(a.opts.MachineToken); token != "" {
		authMiddleware = middleware.MachineAuth(token, authMiddleware)
	}
	apiProtected := apiPublic.Group("", authMiddleware)

	permChecker := middleware.Perm

	// 各模块注册公开路由与受保护路由
	for _, mod := range a.modules {
		mod.RegisterRoutes(apiPublic, apiProtected, i, permChecker)
	}

	// 模块提供的根级路由在 /api 路由之后注册，保持固定协议前缀不被框架前缀重写。
	for _, mod := range a.modules {
		if root, ok := mod.(RootRouteModule); ok {
			root.RegisterRootRoutes(r, i)
		}
	}

	// 未匹配路由的接管（如网关反向代理）：实现了 NoRouteModule 的模块优先，
	// 未命中时由模块自行回退默认 SPA/404；gin 只保留最后一个 NoRoute，
	// 因此至多允许一个模块实现该接口，超过一个属装配错误。
	var noRouteOwner NoRouteModule
	for _, mod := range a.modules {
		nr, ok := mod.(NoRouteModule)
		if !ok {
			continue
		}
		if noRouteOwner != nil {
			return fmt.Errorf("adminserver: 仅允许一个模块实现 NoRouteModule，检测到多个（含 %q）", mod.Name())
		}
		noRouteOwner = nr
	}
	if noRouteOwner != nil {
		noRouteOwner.RegisterNoRoute(r, i)
	} else {
		// 静态资源与 404/405 处理
		r.NoRoute(engine.NotFoundHandler(cfg, a.opts.EmbedStatic))
	}
	r.NoMethod(func(c *gin.Context) {
		response.Fail(c, errcode.A0405)
	})

	a.engine = r

	// 9. 构建 HTTP Server
	a.server = &http.Server{
		Addr:         cfg.Addr(),
		Handler:      r,
		ReadTimeout:  time.Duration(cfg.Server.ReadTimeout) * time.Second,
		WriteTimeout: time.Duration(cfg.Server.WriteTimeout) * time.Second,
	}

	return nil
}

// Run 启动 HTTP 服务并进入生命周期监听（阻塞直到收到退出信号或发生严重异常）
func (a *Application) Run() error {
	if err := a.Build(); err != nil {
		return err
	}

	shutdownRegistry := do.MustInvoke[*di.ShutdownRegistry](a.injector)
	defer func() {
		shutdownRegistry.Run()
		_ = database.CloseDB(a.db)
	}()

	for _, mod := range a.modules {
		if starter, ok := mod.(Startable); ok {
			if err := starter.Start(); err != nil {
				return fmt.Errorf("adminserver: module %s start failed: %w", mod.Name(), err)
			}
		}
	}

	return engine.Serve(a.server, a.cfg, a.logger)
}
