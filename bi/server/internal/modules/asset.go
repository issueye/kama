package modules

import (
	"context"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	"gorm.io/gorm"

	"bi/internal/handler"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/service"
	transporthttp "bi/internal/transport/http"

	"kama/backend/pkg/adminserver"
	adminaudit "kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/dashboard"
	"kama/backend/pkg/pagex"
)

// assetModule 是资源域模块：图片/视频素材的落盘、列表与静态访问。
type assetModule struct {
	assets *repository.AssetRepo
}

// NewAssetModule 创建资源域模块。
func NewAssetModule() adminserver.Module { return &assetModule{} }

func (m *assetModule) Name() string { return "asset" }

func (m *assetModule) Models() []any { return []any{&entity.BiAsset{}} }

func (m *assetModule) RegisterDI(i *do.Injector, db *gorm.DB) error {
	cfg, err := hostConfig(i)
	if err != nil {
		return err
	}

	m.assets = repository.NewAssetRepo(db)
	do.Provide(i, func(*do.Injector) (*repository.AssetRepo, error) { return m.assets, nil })

	do.Provide(i, func(inj *do.Injector) (*service.AssetService, error) {
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		return service.NewAssetService(m.assets, cfg.Resource.MaxImageMB, cfg.Resource.MaxMediaMB).WithAudit(auditRepo), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.AssetHandler, error) {
		return handler.NewAssetHandler(do.MustInvoke[*service.AssetService](inj)), nil
	})
	return nil
}

func (m *assetModule) RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	transporthttp.RegisterAssetRoutes(public, protected, i, perm)
}

// Seeds 资源域无演示数据：素材由使用者上传。
func (m *assetModule) Seeds(*gorm.DB) error { return nil }

var _ dashboard.Contributor = (*assetModule)(nil)

// Contribution 向工作台贡献素材规模：stats.assets。
func (m *assetModule) Contribution(ctx context.Context, _ int) (dashboard.Section, error) {
	if m.assets == nil {
		return dashboard.Section{}, nil
	}
	p := pagex.Page{Page: 1, PageSize: 1}
	p.Normalize()
	_, total, err := m.assets.List(ctx, p, repository.AssetFilter{})
	if err != nil {
		return dashboard.Section{}, nil
	}
	return dashboard.Section{Stats: map[string]int64{"assets": total}}, nil
}
