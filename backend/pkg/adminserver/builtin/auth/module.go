package auth

import (
	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/feature"
	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/tokenx"
	"github.com/samber/do"
	"gorm.io/gorm"
)

// Module 认证模块
type Module struct{}

func NewModule() *Module {
	return &Module{}
}

func (m *Module) Name() string {
	return "auth"
}

func (m *Module) Models() []any {
	return nil
}

func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	do.Provide(i, func(inj *do.Injector) (*Service, error) {
		users := do.MustInvoke[*rbac.UserRepo](inj)
		permRepo := do.MustInvoke[*rbac.PermissionRepo](inj)
		perms := do.MustInvoke[*rbac.PermCache](inj)
		tokenMgr := do.MustInvoke[*tokenx.Manager[uint]](inj)
		auditRepo, _ := do.Invoke[*audit.Repository](inj)
		var featMgr middleware.FeatureChecker
		if f, err := do.Invoke[*feature.Manager](inj); err == nil {
			featMgr = f
		}
		return NewService(users, permRepo, perms, auditRepo, tokenMgr, featMgr), nil
	})
	do.Provide(i, func(inj *do.Injector) (*Handler, error) {
		return NewHandler(do.MustInvoke[*Service](inj)), nil
	})
	return nil
}

func (m *Module) RegisterRoutes(public *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm func(codes ...string) gin.HandlerFunc) {
	h := func() *Handler { return do.MustInvoke[*Handler](i) }
	var featMgr middleware.FeatureChecker
	if f, err := do.Invoke[*feature.Manager](i); err == nil {
		featMgr = f
	}

	// 免鉴权公开接口
	public.POST("/auth/login", func(c *gin.Context) { h().Login(c) })
	public.POST("/auth/refresh", func(c *gin.Context) { h().Refresh(c) })

	// 受保护会话接口（仅需登录）
	protected.POST("/auth/logout", func(c *gin.Context) { h().Logout(c) })
	protected.GET("/auth/me", func(c *gin.Context) { h().Me(c) })
	protected.GET("/auth/menus", func(c *gin.Context) { h().Menus(c) })
	protected.PUT("/auth/password", middleware.RequireFeature(featMgr, "allow_self_password"), func(c *gin.Context) { h().ChangePassword(c) })
	protected.PUT("/auth/profile", func(c *gin.Context) { h().UpdateProfile(c) })
}

func (m *Module) Seeds(db *gorm.DB) error {
	return nil
}
