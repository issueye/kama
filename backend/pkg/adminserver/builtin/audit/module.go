package audit

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/feature"
	"kama/backend/pkg/adminserver/model/entity"
)

// Module 审计模块
type Module struct{}

func NewModule() *Module {
	return &Module{}
}

func (m *Module) Name() string {
	return "audit"
}

func (m *Module) Models() []any {
	return []any{&entity.SysAudit{}}
}

func (m *Module) RegisterDI(i *do.Injector, db *gorm.DB) error {
	do.Provide(i, func(inj *do.Injector) (*Repository, error) {
		repo := NewRepository(db)
		if feat, err := do.Invoke[*feature.Manager](inj); err == nil {
			repo.WithFeatures(feat)
		}
		return repo, nil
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
	protected.GET("/audit", perm("system:audit:list"), func(c *gin.Context) { h().List(c) })
}

func (m *Module) Seeds(db *gorm.DB) error {
	return nil
}
