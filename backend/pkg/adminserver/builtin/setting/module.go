package setting

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/feature"
	"kama/backend/pkg/adminserver/model/entity"
)

// Module 系统配置与特性开关模块
type Module struct {
	defaultTitle string
}

func NewModule(defaultTitle string) *Module {
	return &Module{defaultTitle: defaultTitle}
}

func (m *Module) Name() string {
	return "setting"
}

func (m *Module) Models() []any {
	return []any{&entity.SysSetting{}}
}

func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	do.Provide(i, func(inj *do.Injector) (*Repository, error) {
		return NewRepository(db), nil
	})
	do.Provide(i, func(inj *do.Injector) (*Service, error) {
		repo := do.MustInvoke[*Repository](inj)
		featMgr := do.MustInvoke[*feature.Manager](inj)
		auditRepo, _ := do.Invoke[*audit.Repository](inj)
		return NewService(repo, featMgr, auditRepo, m.defaultTitle), nil
	})
	do.Provide(i, func(inj *do.Injector) (*Handler, error) {
		return NewHandler(do.MustInvoke[*Service](inj)), nil
	})
	return nil
}

func (m *Module) RegisterRoutes(public *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm func(codes ...string) gin.HandlerFunc) {
	h := func() *Handler { return do.MustInvoke[*Handler](i) }

	// GET /api/features 只需登录，下发当前已启用的特性字典（供前端 UI 动态展示或隐藏入口）
	protected.GET("/features", func(c *gin.Context) { h().Features(c) })

	// GET /api/settings 查看系统配置与特性列表
	protected.GET("/settings", func(c *gin.Context) { h().Get(c) })

	// PUT /api/settings 更新系统配置与动态参数
	protected.PUT("/settings", perm("system:setting:update"), func(c *gin.Context) { h().Update(c) })
}

func (m *Module) Seeds(db *gorm.DB) error {
	featMgr := feature.NewManager(db)
	return featMgr.Seeds(db)
}
