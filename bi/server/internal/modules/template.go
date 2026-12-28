package modules

import (
	"context"
	"fmt"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"

	"bi/internal/handler"
	"bi/internal/migrator"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/service"
	transporthttp "bi/internal/transport/http"

	"kama/backend/pkg/adminserver"
	adminaudit "kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/dashboard"
)

// templateModule 是模板域模块：设计模板（大屏骨架）与组合组件（物料片段）。
type templateModule struct {
	templates *repository.TemplateRepo
}

// NewTemplateModule 创建模板域模块。
func NewTemplateModule() adminserver.Module { return &templateModule{} }

func (m *templateModule) Name() string { return "template" }

func (m *templateModule) Models() []any {
	return []any{&entity.BiScreenTemplate{}, &entity.BiWidgetComposite{}}
}

func (m *templateModule) RegisterDI(i *do.Injector, db *gorm.DB) error {
	m.templates = repository.NewTemplateRepo(db)
	composites := repository.NewCompositeRepo(db)
	screens := do.MustInvoke[*repository.ScreenRepo](i)
	widgets := do.MustInvoke[*repository.WidgetRepo](i)

	do.Provide(i, func(*do.Injector) (*repository.TemplateRepo, error) { return m.templates, nil })
	do.Provide(i, func(*do.Injector) (*repository.CompositeRepo, error) { return composites, nil })

	do.Provide(i, func(inj *do.Injector) (*service.TemplateService, error) {
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		return service.NewTemplateService(m.templates, screens, widgets).WithAudit(auditRepo), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.CompositeService, error) {
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		return service.NewCompositeService(composites).WithAudit(auditRepo), nil
	})

	do.Provide(i, func(inj *do.Injector) (*handler.TemplateHandler, error) {
		return handler.NewTemplateHandler(do.MustInvoke[*service.TemplateService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.CompositeHandler, error) {
		return handler.NewCompositeHandler(do.MustInvoke[*service.CompositeService](inj)), nil
	})
	return nil
}

func (m *templateModule) RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	transporthttp.RegisterTemplateRoutes(public, protected, i, perm)
}

// Seeds 写入 3 个内置设计模板。
func (m *templateModule) Seeds(db *gorm.DB) error {
	if err := migrator.SeedTemplate(db); err != nil {
		return fmt.Errorf("template: %w", err)
	}
	return nil
}

var _ dashboard.Contributor = (*templateModule)(nil)

// Contribution 向工作台贡献模板规模：stats.templates。
func (m *templateModule) Contribution(ctx context.Context, _ int) (dashboard.Section, error) {
	if m.templates == nil {
		return dashboard.Section{}, nil
	}
	total, err := m.templates.CountAll(ctx)
	if err != nil {
		return dashboard.Section{}, nil
	}
	return dashboard.Section{Stats: map[string]int64{"templates": total}}, nil
}
