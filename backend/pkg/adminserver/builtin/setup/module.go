package setup

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/config"
)

// Module 初始化引导向导模块
type Module struct {
	autoRestart bool
}

func NewModule(autoRestart bool) *Module {
	return &Module{autoRestart: autoRestart}
}

func (m *Module) Name() string {
	return "setup"
}

func (m *Module) Models() []any {
	return nil
}

func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	do.Provide(i, func(inj *do.Injector) (*Service, error) {
		cfg := do.MustInvoke[*config.Config](inj)
		users := do.MustInvoke[*rbac.UserRepo](inj)
		roles := do.MustInvoke[*rbac.RoleRepo](inj)
		auditRepo, _ := do.Invoke[*audit.Repository](inj)
		return NewService(cfg, users, roles, auditRepo), nil
	})
	do.Provide(i, func(inj *do.Injector) (*Handler, error) {
		service := do.MustInvoke[*Service](inj)
		return NewHandler(service, m.autoRestart), nil
	})
	return nil
}

func (m *Module) RegisterRoutes(public *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm func(codes ...string) gin.HandlerFunc) {
	h := func() *Handler { return do.MustInvoke[*Handler](i) }

	public.GET("/setup/status", func(c *gin.Context) { h().Status(c) })
	public.POST("/setup/db-test", func(c *gin.Context) { h().DbTest(c) })
	public.POST("/setup/db", func(c *gin.Context) { h().SaveDb(c) })
	public.POST("/setup", func(c *gin.Context) { h().Initialize(c) })
}

func (m *Module) Seeds(db *gorm.DB) error {
	return nil
}
