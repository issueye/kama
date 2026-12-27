package rbac

import (
	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/dashboard"
	"kama/backend/pkg/adminserver/model/entity"
	"github.com/samber/do"
	"gorm.io/gorm"
)

// Extensions 汇总由宿主注册的可选 RBAC 扩展。
type Extensions struct {
	UserOrgUnitValidator UserOrgUnitValidator
	PermissionScope      PermissionScope
}

// Module RBAC 权限与用户管理模块
type Module struct {
	extensions Extensions
}

func NewModule(extensions ...Extensions) *Module {
	module := &Module{}
	if len(extensions) > 0 {
		module.extensions = extensions[0]
	}
	return module
}

func (m *Module) Name() string {
	return "rbac"
}

func (m *Module) Models() []any {
	return []any{
		&entity.SysUser{},
		&entity.SysRole{},
		&entity.SysPermission{},
		&entity.SysUserRole{},
		&entity.SysRolePermission{},
	}
}

func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	do.Provide(i, func(inj *do.Injector) (*UserRepo, error) {
		return NewUserRepo(db), nil
	})
	do.Provide(i, func(inj *do.Injector) (*RoleRepo, error) {
		return NewRoleRepo(db), nil
	})
	do.Provide(i, func(inj *do.Injector) (*PermissionRepo, error) {
		return NewPermissionRepo(db), nil
	})
	do.Provide(i, func(inj *do.Injector) (*PermCache, error) {
		return NewPermCache(
			do.MustInvoke[*UserRepo](inj),
			do.MustInvoke[*PermissionRepo](inj),
			m.extensions.PermissionScope,
		), nil
	})

	do.Provide(i, func(inj *do.Injector) (*UserService, error) {
		auditRepo, _ := do.Invoke[*audit.Repository](inj)
		return NewUserService(
			do.MustInvoke[*UserRepo](inj),
			do.MustInvoke[*RoleRepo](inj),
			do.MustInvoke[*PermCache](inj),
			auditRepo,
			m.extensions.UserOrgUnitValidator,
		), nil
	})
	do.Provide(i, func(inj *do.Injector) (*RoleService, error) {
		auditRepo, _ := do.Invoke[*audit.Repository](inj)
		return NewRoleService(
			do.MustInvoke[*RoleRepo](inj),
			do.MustInvoke[*PermissionRepo](inj),
			do.MustInvoke[*PermCache](inj),
			auditRepo,
		), nil
	})
	do.Provide(i, func(inj *do.Injector) (*PermissionService, error) {
		auditRepo, _ := do.Invoke[*audit.Repository](inj)
		return NewPermissionService(
			do.MustInvoke[*PermissionRepo](inj),
			do.MustInvoke[*PermCache](inj),
			m.extensions.PermissionScope,
			auditRepo,
		), nil
	})
	do.Provide(i, func(inj *do.Injector) (*DashboardService, error) {
		auditRepo, _ := do.Invoke[*audit.Repository](inj)
		return NewDashboardService(
			do.MustInvoke[*UserRepo](inj),
			do.MustInvoke[*RoleRepo](inj),
			auditRepo,
			do.MustInvoke[[]dashboard.Contributor](inj)...,
		), nil
	})

	do.Provide(i, func(inj *do.Injector) (*UserHandler, error) {
		return NewUserHandler(do.MustInvoke[*UserService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*RoleHandler, error) {
		return NewRoleHandler(do.MustInvoke[*RoleService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*PermissionHandler, error) {
		return NewPermissionHandler(do.MustInvoke[*PermissionService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*DashboardHandler, error) {
		return NewDashboardHandler(do.MustInvoke[*DashboardService](inj)), nil
	})

	return nil
}

func (m *Module) RegisterRoutes(public *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm func(codes ...string) gin.HandlerFunc) {
	userH := func() *UserHandler { return do.MustInvoke[*UserHandler](i) }
	roleH := func() *RoleHandler { return do.MustInvoke[*RoleHandler](i) }
	permH := func() *PermissionHandler { return do.MustInvoke[*PermissionHandler](i) }
	dashH := func() *DashboardHandler { return do.MustInvoke[*DashboardHandler](i) }

	// 工作台
	protected.GET("/dashboard", perm("dashboard"), func(c *gin.Context) { dashH().Overview(c) })

	// 角色下拉项（仅需登录）
	protected.GET("/roles/options", func(c *gin.Context) { roleH().Options(c) })

	// 用户管理
	protected.GET("/users", perm("system:user:list"), func(c *gin.Context) { userH().List(c) })
	protected.POST("/users", perm("system:user:create"), func(c *gin.Context) { userH().Create(c) })
	protected.GET("/users/:id", perm("system:user:list"), func(c *gin.Context) { userH().Get(c) })
	protected.PUT("/users/:id", perm("system:user:update"), func(c *gin.Context) { userH().Update(c) })
	protected.DELETE("/users/:id", perm("system:user:delete"), func(c *gin.Context) { userH().Delete(c) })
	protected.PUT("/users/:id/status", perm("system:user:status"), func(c *gin.Context) { userH().UpdateStatus(c) })
	protected.PUT("/users/:id/password", perm("system:user:resetPwd"), func(c *gin.Context) { userH().ResetPassword(c) })
	protected.PUT("/users/:id/roles", perm("system:user:assignRole"), func(c *gin.Context) { userH().AssignRoles(c) })

	// 角色管理
	protected.GET("/roles", perm("system:role:list"), func(c *gin.Context) { roleH().List(c) })
	protected.POST("/roles", perm("system:role:create"), func(c *gin.Context) { roleH().Create(c) })
	protected.PUT("/roles/:id", perm("system:role:update"), func(c *gin.Context) { roleH().Update(c) })
	protected.DELETE("/roles/:id", perm("system:role:delete"), func(c *gin.Context) { roleH().Delete(c) })
	protected.GET("/roles/:id/permissions", perm("system:role:list"), func(c *gin.Context) { roleH().Permissions(c) })
	protected.PUT("/roles/:id/permissions", perm("system:role:grant"), func(c *gin.Context) { roleH().Grant(c) })

	// 权限管理
	protected.GET("/permissions/tree", perm("system:permission:list"), func(c *gin.Context) { permH().Tree(c) })
	protected.POST("/permissions", perm("system:permission:create"), func(c *gin.Context) { permH().Create(c) })
	protected.PUT("/permissions/:id", perm("system:permission:update"), func(c *gin.Context) { permH().Update(c) })
	protected.DELETE("/permissions/:id", perm("system:permission:delete"), func(c *gin.Context) { permH().Delete(c) })
}

func (m *Module) Seeds(db *gorm.DB) error {
	return SeedRbac(db)
}
