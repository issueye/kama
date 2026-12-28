// Package license 把授权管理系统的业务装配为 adminserver 微内核模块：
// 产品 / 客户 / 授权（签发、校验、下载、撤销与恢复）/ 签发密钥，并向框架工作台贡献统计。
//
// 装配要点：
//   - 通用能力（用户 / 角色 / 权限 / 审计 / 设置 / 偏好 / 初始化 / SSO）由 adminserver 内置模块提供；
//   - 业务只依赖窄接口 service.AuditLogger（本地适配器桥接到框架 sys_audit）；
//   - 工作台经 dashboard.Contributor 贡献（框架内核已提供 users / roles / recentAudit）；
//   - 内置产品种子（bi）随二进制 embed，Seeds 阶段幂等写入。
package license

import (
	"context"
	"embed"
	"fmt"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"

	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/dashboard"
	adminentity "kama/backend/pkg/adminserver/model/entity"
	lsconfig "license/internal/config"
	"license/internal/handler"
	"license/internal/model/entity"
	"license/internal/repository"
	"license/internal/service"
)

// seedFS 内置产品种子：code → 注册文件。新增内置产品 = 加一个 JSON 并在 builtinSeeds 登记。
//
//go:embed seed/*.json
var seedFS embed.FS

// builtinSeeds 列出随二进制分发的内置产品；只在不存在时插入，不覆盖用户在页面上的修改。
var builtinSeeds = []string{"bi"}

// Module 实现 adminserver.Module + dashboard.Contributor。
type Module struct {
	cfg  *lsconfig.Config
	dash *service.DashboardService
}

// NewModule 创建授权域模块。
func NewModule(cfg *lsconfig.Config) *Module { return &Module{cfg: cfg} }

func (m *Module) Name() string { return "license" }

// Models 声明业务实体（框架实体由 adminserver 内置模块负责）。
func (m *Module) Models() []any {
	return []any{
		&entity.SysLicense{},
		&entity.SysSetting{},
		&entity.LicenseProduct{},
		&entity.LicenseCustomer{},
	}
}

// auditAdapter 把业务窄接口 AuditLogger 桥接到框架审计表（sys_audit，结构一致）。
type auditAdapter struct{ db *gorm.DB }

func (a auditAdapter) Append(ctx context.Context, username, action, detail, ip string) error {
	return a.db.WithContext(ctx).Create(&adminentity.SysAudit{
		Username: username, Action: action, Detail: detail, IP: ip,
	}).Error
}

// RegisterDI 装配四层与服务。
func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	if m.cfg == nil {
		return fmt.Errorf("license module: host config is nil")
	}
	audit := auditAdapter{db: db}
	do.Provide(i, func(*do.Injector) (*repository.LicenseRepo, error) { return repository.NewLicenseRepo(db), nil })
	do.Provide(i, func(*do.Injector) (*repository.SettingRepo, error) { return repository.NewSettingRepo(db), nil })
	do.Provide(i, func(*do.Injector) (*repository.ProductRepo, error) { return repository.NewProductRepo(db), nil })
	do.Provide(i, func(*do.Injector) (*repository.CustomerRepo, error) { return repository.NewCustomerRepo(db), nil })

	do.Provide(i, func(inj *do.Injector) (*service.KeyService, error) {
		return service.NewKeyService(m.cfg.Keys, audit), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.ProductService, error) {
		svc := service.NewProductService(
			do.MustInvoke[*repository.ProductRepo](inj),
			do.MustInvoke[*repository.LicenseRepo](inj),
			audit,
		)
		for _, code := range builtinSeeds {
			data, err := seedFS.ReadFile("seed/" + code + "-license-registry.json")
			if err != nil {
				return nil, fmt.Errorf("license module: 内置产品种子 %s 缺失: %w", code, err)
			}
			svc.RegisterBuiltin(code, data)
		}
		return svc, nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.CustomerService, error) {
		return service.NewCustomerService(
			do.MustInvoke[*repository.CustomerRepo](inj),
			do.MustInvoke[*repository.LicenseRepo](inj),
			audit,
		), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.LicenseService, error) {
		return service.NewLicenseService(
			do.MustInvoke[*repository.LicenseRepo](inj),
			do.MustInvoke[*repository.SettingRepo](inj),
			do.MustInvoke[*repository.ProductRepo](inj),
			audit,
			do.MustInvoke[*service.KeyService](inj),
			do.MustInvoke[*service.ProductService](inj),
			do.MustInvoke[*service.CustomerService](inj),
		).WithIssuancePolicy(m.cfg.Issuance.DefaultValidityDays, m.cfg.Issuance.MaxValidityDays), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.LicenseHandler, error) {
		return handler.NewLicenseHandler(do.MustInvoke[*service.LicenseService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.ProductHandler, error) {
		return handler.NewProductHandler(do.MustInvoke[*service.ProductService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.CustomerHandler, error) {
		return handler.NewCustomerHandler(do.MustInvoke[*service.CustomerService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.KeyHandler, error) {
		return handler.NewKeyHandler(do.MustInvoke[*service.KeyService](inj)), nil
	})
	// 工作台服务必须**立即构造**：框架在 /api/dashboard 里调 Contribution 时不会触发任何 handler 的
	// 惰性 provider，若放在 do.Provide 的闭包里，m.dash 在首次请求前恒为 nil，贡献恒为空。
	dash := service.NewDashboardService(
		do.MustInvoke[*repository.LicenseRepo](i),
		do.MustInvoke[*service.KeyService](i),
		do.MustInvoke[*repository.ProductRepo](i),
		do.MustInvoke[*repository.CustomerRepo](i),
	)
	m.dash = dash
	do.ProvideValue(i, dash)
	do.Provide(i, func(inj *do.Injector) (*handler.DashboardHandler, error) {
		return handler.NewDashboardHandler(dash), nil
	})
	return nil
}

// RegisterRoutes 注册领域路由（权限码以契约 §12 为准）。
// 工作台 /api/dashboard 归框架（本模块不注册，通过 Contribution 贡献数据）。
func (m *Module) RegisterRoutes(_ *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	licenseH := func() *handler.LicenseHandler { return do.MustInvoke[*handler.LicenseHandler](i) }
	productH := func() *handler.ProductHandler { return do.MustInvoke[*handler.ProductHandler](i) }
	customerH := func() *handler.CustomerHandler { return do.MustInvoke[*handler.CustomerHandler](i) }
	keyH := func() *handler.KeyHandler { return do.MustInvoke[*handler.KeyHandler](i) }

	// 产品管理
	protected.GET("/products", perm("product:list"), func(c *gin.Context) { productH().List(c) })
	protected.POST("/products", perm("product:create"), func(c *gin.Context) { productH().Import(c) })
	protected.GET("/products/options", func(c *gin.Context) { productH().Options(c) }) // 仅登录：签发表单 / 授权筛选
	protected.GET("/products/:id", perm("product:list"), func(c *gin.Context) { productH().Get(c) })
	protected.PUT("/products/:id", perm("product:update"), func(c *gin.Context) { productH().Replace(c) })
	protected.PUT("/products/:id/status", perm("product:update"), func(c *gin.Context) { productH().SetStatus(c) })
	protected.DELETE("/products/:id", perm("product:delete"), func(c *gin.Context) { productH().Delete(c) })

	// 客户管理
	protected.GET("/customers", perm("customer:list"), func(c *gin.Context) { customerH().List(c) })
	protected.POST("/customers", perm("customer:create"), func(c *gin.Context) { customerH().Create(c) })
	protected.GET("/customers/options", func(c *gin.Context) { customerH().Options(c) }) // 仅登录：签发下拉
	protected.GET("/customers/:id", perm("customer:list"), func(c *gin.Context) { customerH().Get(c) })
	protected.PUT("/customers/:id", perm("customer:update"), func(c *gin.Context) { customerH().Update(c) })
	protected.DELETE("/customers/:id", perm("customer:delete"), func(c *gin.Context) { customerH().Delete(c) })

	// 授权管理
	protected.GET("/licenses", perm("license:list"), func(c *gin.Context) { licenseH().List(c) })
	protected.POST("/licenses", perm("license:sign"), func(c *gin.Context) { licenseH().Sign(c) })
	protected.POST("/licenses/verify", perm("license:list"), func(c *gin.Context) { licenseH().Verify(c) })
	protected.GET("/licenses/:id", perm("license:list"), func(c *gin.Context) { licenseH().Get(c) })
	protected.GET("/licenses/:id/download", perm("license:download"), func(c *gin.Context) { licenseH().Download(c) })
	protected.POST("/licenses/:id/revoke", perm("license:revoke"), func(c *gin.Context) { licenseH().Revoke(c) })
	protected.POST("/licenses/:id/restore", perm("license:revoke"), func(c *gin.Context) { licenseH().Restore(c) })
	protected.DELETE("/licenses/:id", perm("license:delete"), func(c *gin.Context) { licenseH().Delete(c) })

	// 密钥管理
	protected.GET("/key", perm("key:read"), func(c *gin.Context) { keyH().Status(c) })
	protected.POST("/key/rotate", perm("key:rotate"), func(c *gin.Context) { keyH().Rotate(c) })
	protected.POST("/key/encrypt", perm("key:rotate"), func(c *gin.Context) { keyH().EncryptPrivate(c) })
}

// Contribution 向框架工作台贡献授权域统计（stats）与业务字段（顶层 data 键）。
func (m *Module) Contribution(ctx context.Context, _ int) (dashboard.Section, error) {
	if m.dash == nil {
		return dashboard.Section{}, nil
	}
	resp, err := m.dash.Overview(ctx)
	if err != nil {
		return dashboard.Section{}, err
	}
	return dashboard.Section{
		Stats: map[string]int64{
			"licenseTotal":     int64(resp.Stats.Total),
			"licenseActive":    int64(resp.Stats.Active),
			"licenseExpired":   int64(resp.Stats.Expired),
			"licensePermanent": int64(resp.Stats.Permanent),
			"licenseRevoked":   int64(resp.Stats.Revoked),
			"products":         resp.Stats.Products,
			"customers":        resp.Stats.Customers,
		},
		Fields: map[string]any{
			"licenseByEdition":      resp.Stats.ByEdition,
			"licenseByProduct":      resp.Stats.ByProduct,
			"licenseExpiringInDays": resp.Stats.ExpiringIn,
			"expiringSoon":          resp.ExpiringSoon,
			"recentLicenses":        resp.Recent,
			"key":                   resp.Key,
		},
	}, nil
}

// ---- 权限 / 菜单种子（权威码：契约 §12）----

type permSeedSpec struct {
	code   string
	name   string
	typ    string
	route  string
	icon   string
	sort   int
	parent string
}

var businessPermSpecs = []permSeedSpec{
	{code: "product", name: "产品管理", typ: adminentity.PermTypeCatalog, route: "/products", icon: "layers", sort: 10},
	{code: "product:list", name: "查看产品", typ: adminentity.PermTypeMenu, route: "/products", icon: "layers", sort: 10, parent: "product"},
	{code: "product:create", name: "导入产品", typ: adminentity.PermTypeAction, sort: 1, parent: "product:list"},
	{code: "product:update", name: "更新产品", typ: adminentity.PermTypeAction, sort: 2, parent: "product:list"},
	{code: "product:delete", name: "删除产品", typ: adminentity.PermTypeAction, sort: 3, parent: "product:list"},

	{code: "customer", name: "客户管理", typ: adminentity.PermTypeCatalog, route: "/customers", icon: "users", sort: 20},
	{code: "customer:list", name: "查看客户", typ: adminentity.PermTypeMenu, route: "/customers", icon: "users", sort: 10, parent: "customer"},
	{code: "customer:create", name: "新建客户", typ: adminentity.PermTypeAction, sort: 1, parent: "customer:list"},
	{code: "customer:update", name: "更新客户", typ: adminentity.PermTypeAction, sort: 2, parent: "customer:list"},
	{code: "customer:delete", name: "删除客户", typ: adminentity.PermTypeAction, sort: 3, parent: "customer:list"},

	{code: "license", name: "授权管理", typ: adminentity.PermTypeCatalog, route: "/licenses", icon: "license", sort: 30},
	{code: "license:list", name: "查看授权", typ: adminentity.PermTypeMenu, route: "/licenses", icon: "license", sort: 10, parent: "license"},
	{code: "license:sign", name: "签发授权", typ: adminentity.PermTypeAction, sort: 1, parent: "license:list"},
	{code: "license:download", name: "下载授权文件", typ: adminentity.PermTypeAction, sort: 2, parent: "license:list"},
	{code: "license:revoke", name: "撤销 / 恢复授权", typ: adminentity.PermTypeAction, sort: 3, parent: "license:list"},
	{code: "license:delete", name: "删除授权记录", typ: adminentity.PermTypeAction, sort: 4, parent: "license:list"},

	{code: "key", name: "密钥管理", typ: adminentity.PermTypeCatalog, route: "/keys", icon: "key", sort: 40},
	{code: "key:read", name: "查看密钥信息", typ: adminentity.PermTypeMenu, route: "/keys", icon: "key", sort: 10, parent: "key"},
	{code: "key:rotate", name: "更换密钥对", typ: adminentity.PermTypeAction, sort: 1, parent: "key:read"},
}

// businessRoleBindings 业务权限到框架内置角色的绑定（admin 全量，operator 可签发 / 撤销 / 维护客户，
// viewer 只读）。与契约 §12.4 一致。
func businessRoleBindings() map[string][]string {
	return map[string][]string{
		adminentity.RoleAdmin: {
			"product", "product:list", "product:create", "product:update", "product:delete",
			"customer", "customer:list", "customer:create", "customer:update", "customer:delete",
			"license", "license:list", "license:sign", "license:download", "license:revoke", "license:delete",
			"key", "key:read", "key:rotate",
		},
		adminentity.RoleOperator: {
			"product", "product:list",
			"customer", "customer:list", "customer:create", "customer:update",
			"license", "license:list", "license:sign", "license:download", "license:revoke",
			"key", "key:read",
		},
		adminentity.RoleViewer: {
			"product", "product:list",
			"customer", "customer:list",
			"license", "license:list",
			"key", "key:read",
		},
	}
}

// Seeds 幂等写入：① 内置产品；② 权限 / 菜单节点并绑定到内置角色。
// 角色尚未初始化时跳过绑定（框架完成初始化后下次启动补绑）。
func (m *Module) Seeds(db *gorm.DB) error {
	// ① 内置产品：经 ProductService 走同一条解析 / 校验链路，保证种子与手工导入口径一致。
	productSvc := service.NewProductService(repository.NewProductRepo(db), repository.NewLicenseRepo(db), nil)
	for _, code := range builtinSeeds {
		data, err := seedFS.ReadFile("seed/" + code + "-license-registry.json")
		if err != nil {
			return fmt.Errorf("license seed: 内置产品 %s 缺失: %w", code, err)
		}
		productSvc.RegisterBuiltin(code, data)
	}
	if err := productSvc.EnsureBuiltin(db.Statement.Context); err != nil {
		return fmt.Errorf("license seed: 写入内置产品失败: %w", err)
	}

	// ② 权限 / 菜单节点。
	permIDs := make(map[string]uint, len(businessPermSpecs))
	for _, spec := range businessPermSpecs {
		var existing adminentity.SysPermission
		err := db.Unscoped().Where("code = ?", spec.code).First(&existing).Error
		if err == nil {
			permIDs[spec.code] = existing.ID
			continue
		}
		if err != gorm.ErrRecordNotFound {
			return fmt.Errorf("license seed: 查询权限失败 %s: %w", spec.code, err)
		}
		row := adminentity.SysPermission{
			ParentID: permIDs[spec.parent],
			Name:     spec.name,
			Code:     spec.code,
			Type:     spec.typ,
			Route:    spec.route,
			Icon:     spec.icon,
			Sort:     spec.sort,
			Status:   adminentity.StatusEnabled,
		}
		if err := db.Create(&row).Error; err != nil {
			return fmt.Errorf("license seed: 写入权限失败 %s: %w", spec.code, err)
		}
		permIDs[spec.code] = row.ID
	}

	for roleCode, codes := range businessRoleBindings() {
		var role adminentity.SysRole
		if err := db.Unscoped().Where("code = ?", roleCode).First(&role).Error; err != nil {
			continue // 角色尚未初始化则跳过（内置角色由框架负责）
		}
		for _, code := range codes {
			pid, ok := permIDs[code]
			if !ok {
				continue
			}
			var link adminentity.SysRolePermission
			err := db.Where("role_id = ? AND permission_id = ?", role.ID, pid).First(&link).Error
			if err == gorm.ErrRecordNotFound {
				if err := db.Create(&adminentity.SysRolePermission{RoleID: role.ID, PermissionID: pid}).Error; err != nil {
					return fmt.Errorf("license seed: 绑定角色权限失败: %w", err)
				}
			}
		}
	}
	return nil
}
