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
	"kama/backend/pkg/pagex"
)

// screenModule 是大屏域模块：大屏本体、组件（Z 轴数组）、投放通道与预览取数。
type screenModule struct {
	screens *repository.ScreenRepo
	owners  *repository.UserLookup
}

// NewScreenModule 创建大屏域模块。
func NewScreenModule() adminserver.Module { return &screenModule{} }

func (m *screenModule) Name() string { return "screen" }

func (m *screenModule) Models() []any {
	return []any{&entity.BiScreen{}, &entity.BiScreenWidget{}}
}

func (m *screenModule) RegisterDI(i *do.Injector, db *gorm.DB) error {
	m.screens = repository.NewScreenRepo(db)
	widgets := repository.NewWidgetRepo(db)
	m.owners = repository.NewUserLookup(db)

	do.Provide(i, func(*do.Injector) (*repository.ScreenRepo, error) { return m.screens, nil })
	do.Provide(i, func(*do.Injector) (*repository.WidgetRepo, error) { return widgets, nil })

	do.Provide(i, func(inj *do.Injector) (*service.ScreenService, error) {
		// 归属人显示名走窄接口 OwnerNames（由 repository.UserLookup 实现），
		// 不把框架的用户仓储拖进大屏域；审计走框架 audit 仓储（令牌重置/撤销落审计）。
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		return service.NewScreenService(m.screens, widgets,
			repository.NewDatasetRepo(db), repository.NewDataSourceRepo(db), m.owners, auditRepo), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.WidgetService, error) {
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		return service.NewWidgetService(m.screens, widgets).WithAudit(auditRepo), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.PublishService, error) {
		// 投放编排同时依赖取数与公告两域（懒解析，顺序无关）。
		return service.NewPublishService(
			do.MustInvoke[*service.ScreenService](inj),
			do.MustInvoke[*service.QueryService](inj),
			do.MustInvoke[*service.AnnouncementService](inj),
		), nil
	})

	do.Provide(i, func(inj *do.Injector) (*handler.ScreenHandler, error) {
		return handler.NewScreenHandler(
			do.MustInvoke[*service.ScreenService](inj),
			do.MustInvoke[*service.WidgetService](inj),
		), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.PublicHandler, error) {
		return handler.NewPublicHandler(do.MustInvoke[*service.ScreenService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.PublishHandler, error) {
		return handler.NewPublishHandler(do.MustInvoke[*service.PublishService](inj)), nil
	})
	return nil
}

func (m *screenModule) RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	transporthttp.RegisterScreenRoutes(public, protected, i, perm)
	transporthttp.RegisterPublishRoutes(public, protected, i, perm)
}

// Seeds 写入演示大屏（含 8 个组件与投放令牌）。
func (m *screenModule) Seeds(db *gorm.DB) error {
	if err := migrator.SeedScreen(db); err != nil {
		return fmt.Errorf("screen: %w", err)
	}
	return nil
}

var _ dashboard.Contributor = (*screenModule)(nil)

// Contribution 向工作台贡献大屏统计与近期大屏列表。
// 键名：stats.screens / stats.publishedScreens，fields.recentScreens。
func (m *screenModule) Contribution(ctx context.Context, limit int) (dashboard.Section, error) {
	if m.screens == nil {
		return dashboard.Section{}, nil
	}

	section := dashboard.Section{Stats: map[string]int64{}}

	// 全量计数用 1 条/页的最小查询（仓储返回总数，不拉全表）。
	countPage := pagex.Page{Page: 1, PageSize: 1}
	countPage.Normalize()
	if _, total, err := m.screens.List(ctx, countPage, repository.ScreenFilter{}); err == nil {
		section.Stats["screens"] = total
	}
	if _, published, err := m.screens.List(ctx, countPage, repository.ScreenFilter{Status: entity.ScreenPublished}); err == nil {
		section.Stats["publishedScreens"] = published
	}

	// 近期大屏：工作台按行渲染「名称 / 状态 / 更新时间」，并给出直达设计器的 code。
	recentPage := pagex.Page{Page: 1, PageSize: limit}
	recentPage.Normalize()
	if recent, _, err := m.screens.List(ctx, recentPage, repository.ScreenFilter{}); err == nil {
		items := make([]map[string]any, 0, len(recent))
		for _, row := range recent {
			items = append(items, map[string]any{
				"id":        row.ID,
				"name":      row.Name,
				"code":      row.Code,
				"status":    row.Status,
				"updatedAt": row.UpdatedAt,
			})
		}
		section.Fields = map[string]any{"recentScreens": items}
	}

	return section, nil
}
