package repository

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"kama/backend/pkg/pagex"
)

// CompositeFilter 是组合列表筛选（DOC-04 §3.14）：关键词命中 name，分类精确匹配。
type CompositeFilter struct {
	Keyword  string
	Category string
}

// CompositeRepo 封装 bi_widget_composite。
type CompositeRepo struct{ db *gorm.DB }

// NewCompositeRepo 由 di 装配。
func NewCompositeRepo(db *gorm.DB) *CompositeRepo { return &CompositeRepo{db: db} }

// WithTx 返回事务副本。
func (r *CompositeRepo) WithTx(tx *gorm.DB) *CompositeRepo {
	if tx == nil {
		return r
	}
	return &CompositeRepo{db: tx}
}

// FindByID 查询不存在返回 (nil, nil)，由 service 翻译成 B0523。
func (r *CompositeRepo) FindByID(ctx context.Context, id uint) (*entity.BiWidgetComposite, error) {
	var c entity.BiWidgetComposite
	err := r.db.WithContext(ctx).Where("id = ?", id).First(&c).Error
	switch {
	case err == nil:
		return &c, nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return nil, nil
	default:
		return nil, err
	}
}

// List 分页查询，按更新时间倒序。
func (r *CompositeRepo) List(ctx context.Context, p pagex.Page, f CompositeFilter) ([]entity.BiWidgetComposite, int64, error) {
	p.Normalize()

	base := func() *gorm.DB {
		q := r.db.WithContext(ctx).Model(&entity.BiWidgetComposite{})
		if kw := strings.TrimSpace(f.Keyword); kw != "" {
			like := "%" + compositeLikePattern(kw) + "%"
			q = q.Where("name LIKE ? ESCAPE '\\'", like)
		}
		if c := strings.TrimSpace(f.Category); c != "" {
			q = q.Where("category = ?", c)
		}
		return q
	}

	var total int64
	if err := base().Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var list []entity.BiWidgetComposite
	if err := base().Order(compositeOrderClause(p.Sort)).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, err
	}
	return list, total, nil
}

func (r *CompositeRepo) Create(ctx context.Context, c *entity.BiWidgetComposite) error {
	return r.db.WithContext(ctx).Create(c).Error
}

// Update 只写显式列。
func (r *CompositeRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&entity.BiWidgetComposite{}).Where("id = ?", id).Updates(fields).Error
}

// Delete 软删除组合，返回是否真的删到行。
func (r *CompositeRepo) Delete(ctx context.Context, id uint) (bool, error) {
	res := r.db.WithContext(ctx).Delete(&entity.BiWidgetComposite{}, id)
	if res.Error != nil {
		return false, res.Error
	}
	return res.RowsAffected > 0, nil
}

// CountByName 名称唯一性校验。
func (r *CompositeRepo) CountByName(ctx context.Context, name string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Model(&entity.BiWidgetComposite{}).Where("name = ?", name)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, q.Count(&n).Error
}

// CategoryOptions 供前端类别下拉，去重排序。
func (r *CompositeRepo) CategoryOptions(ctx context.Context) ([]string, error) {
	var cats []string
	err := r.db.WithContext(ctx).Model(&entity.BiWidgetComposite{}).
		Where("category <> ''").Distinct().Order("category asc").Pluck("category", &cats).Error
	if err != nil {
		return nil, err
	}
	if cats == nil {
		cats = []string{}
	}
	return cats, nil
}

var compositeSortColumns = map[string]string{
	"createdAt": "created_at",
	"updatedAt": "updated_at",
	"name":      "name",
	"id":        "id",
}

func compositeOrderClause(sort string) string {
	field, dir, _ := strings.Cut(strings.TrimSpace(sort), ":")
	col, ok := compositeSortColumns[strings.TrimSpace(field)]
	if !ok {
		return "updated_at desc"
	}
	if strings.EqualFold(strings.TrimSpace(dir), "asc") {
		return col + " asc"
	}
	return col + " desc"
}

// CountAll 返回所有组合数量（用于授权配额校验）。
func (r *CompositeRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiWidgetComposite{}).Count(&n).Error
	return n, err
}

func compositeLikePattern(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}
