package modules

import (
	"context"
	"fmt"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"

	"bi/internal/driver"
	"bi/internal/handler"
	"bi/internal/migrator"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/script"
	"bi/internal/service"
	transporthttp "bi/internal/transport/http"

	"kama/backend/pkg/adminserver"
	adminaudit "kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/dashboard"
	"kama/backend/pkg/cryptox"
)

// dataModule 是数据域模块：数据源（连接池 + SQL 安全网关）、数据集与取数服务。
type dataModule struct {
	// 仓储在 RegisterDI 阶段构造并留存，供工作台贡献复用（贡献发生在每个请求上）。
	datasources *repository.DataSourceRepo
	datasets    *repository.DatasetRepo
}

// NewDataModule 创建数据域模块。
func NewDataModule() adminserver.Module { return &dataModule{} }

func (m *dataModule) Name() string { return "data" }

func (m *dataModule) Models() []any {
	return []any{&entity.BiDataSource{}, &entity.BiDataSet{}}
}

func (m *dataModule) RegisterDI(i *do.Injector, db *gorm.DB) error {
	cfg, err := hostConfig(i)
	if err != nil {
		return err
	}

	m.datasources = repository.NewDataSourceRepo(db)
	m.datasets = repository.NewDatasetRepo(db)

	do.Provide(i, func(*do.Injector) (*repository.DataSourceRepo, error) { return m.datasources, nil })
	do.Provide(i, func(*do.Injector) (*repository.DatasetRepo, error) { return m.datasets, nil })

	do.Provide(i, func(inj *do.Injector) (*service.DataSourceService, error) {
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		return service.NewDataSourceService(
			m.datasources,
			do.MustInvoke[*cryptox.Aead](inj),
			do.MustInvoke[*driver.Manager](inj),
			cfg, auditRepo,
		), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.QueryService, error) {
		return service.NewQueryService(
			m.datasources,
			m.datasets,
			do.MustInvoke[*cryptox.Aead](inj),
			do.MustInvoke[*driver.Manager](inj),
			cfg,
			do.MustInvoke[*script.Engine](inj),
		), nil
	})
	do.Provide(i, func(inj *do.Injector) (*service.DatasetService, error) {
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		return service.NewDatasetService(
			m.datasets,
			m.datasources,
			do.MustInvoke[*service.DataSourceService](inj),
			do.MustInvoke[*service.QueryService](inj),
			do.MustInvoke[*script.Engine](inj),
			auditRepo,
		), nil
	})

	do.Provide(i, func(inj *do.Injector) (*handler.DataSourceHandler, error) {
		return handler.NewDataSourceHandler(do.MustInvoke[*service.DataSourceService](inj)), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.DatasetHandler, error) {
		return handler.NewDatasetHandler(
			do.MustInvoke[*service.DatasetService](inj),
			do.MustInvoke[*service.QueryService](inj),
		), nil
	})
	return nil
}

func (m *dataModule) RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	transporthttp.RegisterDataRoutes(public, protected, i, perm)
}

// Seeds 写入演示数据源（本地演示库 / 内置脚本引擎）与演示数据集。
func (m *dataModule) Seeds(db *gorm.DB) error {
	if err := migrator.SeedData(db); err != nil {
		return fmt.Errorf("data: %w", err)
	}
	return nil
}

// 编译期断言：数据域必须实现工作台贡献契约（方法名/签名不符即编译失败，
// 否则贡献会静默失效、工作台只剩框架数据）。
var _ dashboard.Contributor = (*dataModule)(nil)

// Contribution 向工作台贡献数据域统计与数据源健康状态。
// 键名与前端 pages/dashboard 消费的字段一一对应：
// stats.datasources / stats.datasets，fields.datasourceHealth。
func (m *dataModule) Contribution(ctx context.Context, limit int) (dashboard.Section, error) {
	if m.datasources == nil || m.datasets == nil {
		return dashboard.Section{}, nil
	}

	section := dashboard.Section{Stats: map[string]int64{}}

	if total, err := m.datasources.CountAll(ctx); err == nil {
		section.Stats["datasources"] = total
	}
	if total, err := m.datasets.CountAll(ctx); err == nil {
		section.Stats["datasets"] = total
	}

	// 数据源健康：工作台按行渲染「名称 / 类型 / 状态」，因此这里给出扁平列表（最多 limit 条）。
	rows, _, err := m.datasources.List(ctx, repository.DataSourceFilter{})
	if err == nil {
		if limit > 0 && len(rows) > limit {
			rows = rows[:limit]
		}
		health := make([]map[string]any, 0, len(rows))
		for _, row := range rows {
			health = append(health, map[string]any{
				"id":     row.ID,
				"name":   row.Name,
				"type":   row.Type,
				"status": row.Status,
			})
		}
		section.Fields = map[string]any{"datasourceHealth": health}
	}

	return section, nil
}
