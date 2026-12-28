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
)

// announcementModule 是公告域模块：后台公告管理与投放页公告轮询。
type announcementModule struct {
	announcements *repository.AnnouncementRepo
}

// NewAnnouncementModule 创建公告域模块。
func NewAnnouncementModule() adminserver.Module { return &announcementModule{} }

func (m *announcementModule) Name() string { return "announcement" }

func (m *announcementModule) Models() []any { return []any{&entity.BiAnnouncement{}} }

func (m *announcementModule) RegisterDI(i *do.Injector, db *gorm.DB) error {
	m.announcements = repository.NewAnnouncementRepo(db)
	do.Provide(i, func(*do.Injector) (*repository.AnnouncementRepo, error) { return m.announcements, nil })

	do.Provide(i, func(inj *do.Injector) (*service.AnnouncementService, error) {
		auditRepo, _ := do.Invoke[*adminaudit.Repository](inj)
		return service.NewAnnouncementService(m.announcements).WithAudit(auditRepo), nil
	})
	do.Provide(i, func(inj *do.Injector) (*handler.AnnouncementHandler, error) {
		return handler.NewAnnouncementHandler(do.MustInvoke[*service.AnnouncementService](inj)), nil
	})
	return nil
}

func (m *announcementModule) RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	transporthttp.RegisterAnnouncementRoutes(public, protected, i, perm)
}

// Seeds 公告域无演示数据：投放页公告由使用者在后台发布。
func (m *announcementModule) Seeds(*gorm.DB) error { return nil }

var _ dashboard.Contributor = (*announcementModule)(nil)

// Contribution 向工作台贡献公告规模：stats.announcements。
func (m *announcementModule) Contribution(ctx context.Context, _ int) (dashboard.Section, error) {
	if m.announcements == nil {
		return dashboard.Section{}, nil
	}
	total, err := m.announcements.CountAll(ctx)
	if err != nil {
		return dashboard.Section{}, nil
	}
	return dashboard.Section{Stats: map[string]int64{"announcements": total}}, nil
}
