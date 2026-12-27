package preference

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/model/entity"
)

// Module 用户外观偏好模块
type Module struct{}

func NewModule() *Module {
	return &Module{}
}

func (m *Module) Name() string {
	return "preference"
}

func (m *Module) Models() []any {
	return []any{&entity.SysUserPreference{}}
}

func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	do.Provide(i, func(inj *do.Injector) (*Repository, error) {
		return NewRepository(db), nil
	})
	do.Provide(i, func(inj *do.Injector) (*Service, error) {
		return NewService(do.MustInvoke[*Repository](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*Handler, error) {
		return NewHandler(do.MustInvoke[*Service](inj)), nil
	})
	return nil
}

func (m *Module) RegisterRoutes(public *gin.RouterGroup, protected *gin.RouterGroup, i *do.Injector, perm func(codes ...string) gin.HandlerFunc) {
	h := func() *Handler { return do.MustInvoke[*Handler](i) }
	protected.GET("/preferences", func(c *gin.Context) { h().Get(c) })
	protected.PUT("/preferences", func(c *gin.Context) { h().Update(c) })
}

func (m *Module) Seeds(db *gorm.DB) error {
	return nil
}
