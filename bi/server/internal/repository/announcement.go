package repository

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"kama/backend/pkg/pagex"
)

// AnnouncementFilter 是公告列表筛选（DOC-04 §3.16）：关键词命中 title，状态精确匹配。
type AnnouncementFilter struct {
	Keyword string
	Status  *int
}

// AnnouncementRepo 封装 bi_announcement。
type AnnouncementRepo struct{ db *gorm.DB }

// NewAnnouncementRepo 由 di 装配。
func NewAnnouncementRepo(db *gorm.DB) *AnnouncementRepo { return &AnnouncementRepo{db: db} }

// FindByID 查询不存在返回 (nil, nil)，由 service 翻译成 B0525。
func (r *AnnouncementRepo) FindByID(ctx context.Context, id uint) (*entity.BiAnnouncement, error) {
	var a entity.BiAnnouncement
	err := r.db.WithContext(ctx).Where("id = ?", id).First(&a).Error
	switch {
	case err == nil:
		return &a, nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return nil, nil
	default:
		return nil, err
	}
}

// List 分页查询，按 sort 升序、id 倒序。
func (r *AnnouncementRepo) List(ctx context.Context, p pagex.Page, f AnnouncementFilter) ([]entity.BiAnnouncement, int64, error) {
	p.Normalize()

	base := func() *gorm.DB {
		q := r.db.WithContext(ctx).Model(&entity.BiAnnouncement{})
		if kw := strings.TrimSpace(f.Keyword); kw != "" {
			like := "%" + announcementLikePattern(kw) + "%"
			q = q.Where("title LIKE ? ESCAPE '\\'", like)
		}
		if f.Status != nil {
			q = q.Where("status = ?", *f.Status)
		}
		return q
	}

	var total int64
	if err := base().Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var list []entity.BiAnnouncement
	if err := base().Order("sort asc, id desc").Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, err
	}
	return list, total, nil
}

// ListEnabled 全量读取启用态公告（投放页 active 筛选的数据源，公告量级小，不分页）。
func (r *AnnouncementRepo) ListEnabled(ctx context.Context) ([]entity.BiAnnouncement, error) {
	var list []entity.BiAnnouncement
	err := r.db.WithContext(ctx).Model(&entity.BiAnnouncement{}).
		Where("status = ?", entity.StatusEnabled).
		Order("sort asc, id asc").Limit(100).Find(&list).Error
	return list, err
}

// CountAll 返回所有公告数量（用于授权配额校验）。
func (r *AnnouncementRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiAnnouncement{}).Count(&n).Error
	return n, err
}

func (r *AnnouncementRepo) Create(ctx context.Context, a *entity.BiAnnouncement) error {
	return r.db.WithContext(ctx).Create(a).Error
}

// Update 只写显式列。
func (r *AnnouncementRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&entity.BiAnnouncement{}).Where("id = ?", id).Updates(fields).Error
}

// Delete 软删除公告，返回是否真的删到行。
func (r *AnnouncementRepo) Delete(ctx context.Context, id uint) (bool, error) {
	res := r.db.WithContext(ctx).Delete(&entity.BiAnnouncement{}, id)
	if res.Error != nil {
		return false, res.Error
	}
	return res.RowsAffected > 0, nil
}

func announcementLikePattern(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}
