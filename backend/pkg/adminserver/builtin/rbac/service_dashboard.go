package rbac

import (
	"context"
	"time"

	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/dashboard"
	"kama/backend/pkg/adminserver/service"
)

// dashboardRecentLimit 是工作台「最近动态 / 业务最新列表」的统一条数
const dashboardRecentLimit = 8

// DashboardService 负责工作台概览：框架统计 + 最近动态 + 业务模块贡献
type DashboardService struct {
	users        *UserRepo
	roles        *RoleRepo
	audit        *audit.Repository
	contributors []dashboard.Contributor
}

func NewDashboardService(users *UserRepo, roles *RoleRepo, audit *audit.Repository, contributors ...dashboard.Contributor) *DashboardService {
	return &DashboardService{users: users, roles: roles, audit: audit, contributors: contributors}
}

// Overview 聚合查询工作台概览数据。
//
// 返回 map 而非结构体：契约里 GET /api/dashboard 的 data 是
// 「框架字段（stats 的框架键 + recentAudit）+ 业务字段（业务模块贡献，如 stats.announcements、recentAnnounces）」的并集，
// 业务键由模块在运行期决定，无法用固定结构体表达。合并规则见 dashboard.Apply。
func (s *DashboardService) Overview(ctx context.Context) (map[string]any, error) {
	userCount, err := s.users.CountUsers(ctx)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	roleCount, err := s.roles.CountAll(ctx)
	if err != nil {
		return nil, service.Unexpected(err)
	}

	var auditCount int64
	var loginToday int64
	var recentAuditViews []audit.AuditEntryView

	if s.audit != nil {
		auditCount, _ = s.audit.Count(ctx)
		now := time.Now()
		dayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
		loginToday, _ = s.audit.CountLoginSince(ctx, dayStart)

		recent, err := s.audit.ListRecent(ctx, dashboardRecentLimit)
		if err == nil {
			recentAuditViews = make([]audit.AuditEntryView, 0, len(recent))
			for i := range recent {
				recentAuditViews = append(recentAuditViews, audit.AuditEntryView{SysAudit: recent[i]})
			}
		}
	}

	if recentAuditViews == nil {
		recentAuditViews = []audit.AuditEntryView{}
	}

	data := map[string]any{
		"stats": map[string]any{
			"users":      userCount,
			"roles":      roleCount,
			"audit":      auditCount,
			"loginToday": loginToday,
		},
		"recentAudit": recentAuditViews,
	}

	sections := make([]dashboard.Section, 0, len(s.contributors))
	for _, contributor := range s.contributors {
		section, err := contributor.Contribution(ctx, dashboardRecentLimit)
		if err != nil {
			// 业务贡献失败不阻断工作台：框架数据照常返回（与上面审计统计的容错口径一致）
			continue
		}
		sections = append(sections, section)
	}
	dashboard.Apply(data, sections)

	return data, nil
}
