package audit

import (
	"context"
	"time"

	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/pagex"
	"gorm.io/gorm"
)

// Repository 负责操作审计 sys_audit 的读写。
type Repository struct {
	db       *gorm.DB
	features middleware.FeatureChecker
}

func NewRepository(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

// WithFeatures 关联特性开关管理器
func (r *Repository) WithFeatures(features middleware.FeatureChecker) *Repository {
	r.features = features
	return r
}

// Append 追加一条审计。当 audit_enabled == false 时自动放行跳过写入。
func (r *Repository) Append(ctx context.Context, username, action, detail, ip string) error {
	if r.features != nil && !r.features.IsEnabled("audit_enabled") {
		return nil
	}
	return repository.Wrap(r.db.WithContext(ctx).Create(&entity.SysAudit{
		Username: username,
		Action:   action,
		Detail:   detail,
		IP:       ip,
	}).Error)
}

// List 分页查询：action 精确、username/detail 关键字模糊；按时间倒序。
func (r *Repository) List(ctx context.Context, p pagex.Page, action, keyword string) ([]entity.SysAudit, int64, error) {
	q := r.db.WithContext(ctx).Model(&entity.SysAudit{})
	if action != "" {
		q = q.Where("action = ?", action)
	}
	if keyword != "" {
		kw := repository.Like(keyword)
		q = q.Where("(username LIKE ? OR detail LIKE ?)", kw, kw)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, repository.Wrap(err)
	}
	var list []entity.SysAudit
	if err := q.Order("id desc").Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, repository.Wrap(err)
	}
	return list, total, nil
}

// Count 统计审计总数。
func (r *Repository) Count(ctx context.Context) (int64, error) {
	var n int64
	return n, repository.Wrap(r.db.WithContext(ctx).Model(&entity.SysAudit{}).Count(&n).Error)
}

// CountLoginSince 统计 since 之后成功的登录次数。
func (r *Repository) CountLoginSince(ctx context.Context, since time.Time) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.SysAudit{}).
		Where("action = ? AND created_at >= ?", "login", since).Count(&n).Error
	return n, repository.Wrap(err)
}

// ListRecent 取最近 N 条记录。
func (r *Repository) ListRecent(ctx context.Context, limit int) ([]entity.SysAudit, error) {
	var list []entity.SysAudit
	err := r.db.WithContext(ctx).Order("id desc").Limit(limit).Find(&list).Error
	return list, repository.Wrap(err)
}
