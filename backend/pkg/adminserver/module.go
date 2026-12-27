package adminserver

import (
	"fmt"
	"sync"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"
)

// PermChecker 权限码断言函数类型
type PermChecker = func(codes ...string) gin.HandlerFunc

// Module 定义可插拔业务模块契约
type Module interface {
	// Name 返回模块唯一标识（如 "setup", "auth", "rbac", "preference", "setting", "audit" 等）
	Name() string

	// Models 声明当前模块的 GORM 实体定义，用于启动期 AutoMigrate
	Models() []any

	// RegisterDI 在 samber/do 容器中装配 Repository、Service、Handler 等
	RegisterDI(i *do.Injector, db *gorm.DB) error

	// RegisterRoutes 注册本模块公开路由与受保护路由
	// - public: 免鉴权路由组（如 /api/auth/login、/api/setup/*）
	// - protected: 登录后路由组（已挂载 auth 中间件）
	// - perm: 权限校验中间件构造器，如 perm("system:user:create")
	RegisterRoutes(public *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm PermChecker)

	// Seeds 执行幂等数据初始化（如预置系统角色、预置菜单树等）
	Seeds(db *gorm.DB) error
}

// RootRouteModule 由需要挂载非 /api 路由的模块实现。
// 根路由在模块 API 路由注册后调用，适合配置中心开放接口等协议固定路径。
type RootRouteModule interface {
	RegisterRootRoutes(r *gin.Engine, i *do.Injector)
}

// NoRouteModule 由需要接管「未匹配任何路由」请求的模块实现（典型：网关反向代理）。
//
// 框架在注册完全部 API/根路由后、设置默认 404/SPA 兜底前调用本接口；实现者负责在
// 失配时自行回退（通常是调用 engine.NotFoundHandler(cfg, embedStatic) 以继续服务内置 SPA）。
//
// 注意：gin 只保留最后一个 NoRoute，因此**至多一个模块**可实现本接口，超过一个属装配错误
// （框架在 Build 期直接报错）。实现了本接口时，框架不再挂默认 NoRoute。
type NoRouteModule interface {
	RegisterNoRoute(r *gin.Engine, i *do.Injector)
}

// Startable 由拥有后台运行组件的模块实现。组件在数据库迁移、种子和路由完成后启动，
// 并应通过框架的 ShutdownRegistry 登记清理动作。
type Startable interface {
	Start() error
}

// MigrationReportable 由需要向宿主暴露数据迁移报告的模块实现。
// 报告在 AutoMigrate 完成后、Seeds 之前生成，供启动日志、迁移命令和验收使用。
type MigrationReportable interface {
	Migrate(db *gorm.DB) (any, error)
}

// ModuleRegistry 模块注册表
type ModuleRegistry struct {
	mu      sync.RWMutex
	modules []Module
	names   map[string]Module
}

// NewModuleRegistry 创建模块注册表
func NewModuleRegistry() *ModuleRegistry {
	return &ModuleRegistry{
		modules: make([]Module, 0),
		names:   make(map[string]Module),
	}
}

// Register 注册模块；如果模块名已存在则返回错误
func (r *ModuleRegistry) Register(m Module) error {
	if m == nil {
		return fmt.Errorf("adminserver: cannot register nil module")
	}
	r.mu.Lock()
	defer r.mu.Unlock()

	name := m.Name()
	if name == "" {
		return fmt.Errorf("adminserver: module name cannot be empty")
	}
	if _, exists := r.names[name]; exists {
		return fmt.Errorf("adminserver: module %q already registered", name)
	}

	r.modules = append(r.modules, m)
	r.names[name] = m
	return nil
}

// Get 根据名称查找已注册模块
func (r *ModuleRegistry) Get(name string) (Module, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	m, ok := r.names[name]
	return m, ok
}

// Modules 返回所有按注册顺序排列的模块副本
func (r *ModuleRegistry) Modules() []Module {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]Module, len(r.modules))
	copy(out, r.modules)
	return out
}
