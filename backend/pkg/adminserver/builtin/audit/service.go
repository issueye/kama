package audit

import (
	"context"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/pagex"
)

// Service 负责操作审计业务逻辑。
type Service struct {
	repo *Repository
}

func NewService(repo *Repository) *Service {
	return &Service{repo: repo}
}

// AuditEntryView 审计出参视图
type AuditEntryView struct {
	entity.SysAudit
}

// Log 记录一条操作审计
func (s *Service) Log(ctx context.Context, username, action, detail, ip string) error {
	return s.repo.Append(ctx, username, action, detail, ip)
}

// List 分页查询操作审计
func (s *Service) List(ctx context.Context, p pagex.Page, action, keyword string) (*pagex.PageResult[AuditEntryView], error) {
	list, total, err := s.repo.List(ctx, p, action, keyword)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	views := make([]AuditEntryView, 0, len(list))
	for i := range list {
		views = append(views, AuditEntryView{SysAudit: list[i]})
	}
	return &pagex.PageResult[AuditEntryView]{
		List:     views,
		Total:    total,
		Page:     p.Page,
		PageSize: p.PageSize,
	}, nil
}
