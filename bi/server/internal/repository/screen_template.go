package repository

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"kama/backend/pkg/pagex"
)

// TemplateFilter 是模板列表筛选（DOC-04 §3.13）：关键词命中 name，分类/主题精确匹配。
type TemplateFilter struct {
	Keyword  string
	Category string
	Theme    string
}

// TemplateRepo 封装 bi_screen_template。模板与大屏相互独立：删除大屏不影响已另存的模板。
type TemplateRepo struct{ db *gorm.DB }

// NewTemplateRepo 由 di 装配。
func NewTemplateRepo(db *gorm.DB) *TemplateRepo { return &TemplateRepo{db: db} }

// WithTx 返回事务副本（用模板建屏时与大屏写入同事务）。
func (r *TemplateRepo) WithTx(tx *gorm.DB) *TemplateRepo {
	if tx == nil {
		return r
	}
	return &TemplateRepo{db: tx}
}

// Transaction 开启事务（建屏入口复用大屏仓储事务时一般不需要本方法，保留以对齐域约定）。
func (r *TemplateRepo) Transaction(ctx context.Context, fn func(tx *gorm.DB) error) error {
	return r.db.WithContext(ctx).Transaction(fn)
}

// FindByID 查询不存在返回 (nil, nil)，由 service 翻译成 B0522。
func (r *TemplateRepo) FindByID(ctx context.Context, id uint) (*entity.BiScreenTemplate, error) {
	var t entity.BiScreenTemplate
	err := r.db.WithContext(ctx).Where("id = ?", id).First(&t).Error
	switch {
	case err == nil:
		return &t, nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return nil, nil
	default:
		return nil, err
	}
}

// List 分页查询，按更新时间倒序。
func (r *TemplateRepo) List(ctx context.Context, p pagex.Page, f TemplateFilter) ([]entity.BiScreenTemplate, int64, error) {
	p.Normalize()

	base := func() *gorm.DB {
		q := r.db.WithContext(ctx).Model(&entity.BiScreenTemplate{})
		if kw := strings.TrimSpace(f.Keyword); kw != "" {
			like := "%" + templateLikePattern(kw) + "%"
			q = q.Where("name LIKE ? ESCAPE '\\'", like)
		}
		if c := strings.TrimSpace(f.Category); c != "" {
			q = q.Where("category = ?", c)
		}
		if t := strings.TrimSpace(f.Theme); t != "" {
			q = q.Where("theme = ?", t)
		}
		return q
	}

	var total int64
	if err := base().Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var list []entity.BiScreenTemplate
	if err := base().Order(templateOrderClause(p.Sort)).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, err
	}
	return list, total, nil
}

func (r *TemplateRepo) Create(ctx context.Context, t *entity.BiScreenTemplate) error {
	return r.db.WithContext(ctx).Create(t).Error
}

// Update 只写显式列，避免整行 Save 把 default 列写坏。
func (r *TemplateRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&entity.BiScreenTemplate{}).Where("id = ?", id).Updates(fields).Error
}

// Delete 软删除模板，返回是否真的删到行。
func (r *TemplateRepo) Delete(ctx context.Context, id uint) (bool, error) {
	res := r.db.WithContext(ctx).Delete(&entity.BiScreenTemplate{}, id)
	if res.Error != nil {
		return false, res.Error
	}
	return res.RowsAffected > 0, nil
}

// CountByName 名称唯一性校验（普通索引，需仓储显式校验）。
func (r *TemplateRepo) CountByName(ctx context.Context, name string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Model(&entity.BiScreenTemplate{}).Where("name = ?", name)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, q.Count(&n).Error
}

// CategoryOptions 供前端类别下拉，去重排序。
func (r *TemplateRepo) CategoryOptions(ctx context.Context) ([]string, error) {
	var cats []string
	err := r.db.WithContext(ctx).Model(&entity.BiScreenTemplate{}).
		Where("category <> ''").Distinct().Order("category asc").Pluck("category", &cats).Error
	if err != nil {
		return nil, err
	}
	if cats == nil {
		cats = []string{}
	}
	return cats, nil
}

var templateSortColumns = map[string]string{
	"createdAt": "created_at",
	"updatedAt": "updated_at",
	"name":      "name",
	"id":        "id",
}

func templateOrderClause(sort string) string {
	field, dir, _ := strings.Cut(strings.TrimSpace(sort), ":")
	col, ok := templateSortColumns[strings.TrimSpace(field)]
	if !ok {
		return "updated_at desc"
	}
	if strings.EqualFold(strings.TrimSpace(dir), "asc") {
		return col + " asc"
	}
	return col + " desc"
}

// CountAll 返回所有模板数量（用于授权配额校验）。
func (r *TemplateRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.BiScreenTemplate{}).Count(&n).Error
	return n, err
}

func templateLikePattern(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}
