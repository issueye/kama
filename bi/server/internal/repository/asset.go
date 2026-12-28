package repository

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"kama/backend/pkg/pagex"
)

// AssetFilter 是资源列表筛选（DOC-04 §3.15）：关键词命中 name，类型精确匹配。
type AssetFilter struct {
	Keyword string
	Kind    string
}

// AssetRepo 封装 bi_asset。
type AssetRepo struct{ db *gorm.DB }

// NewAssetRepo 由 di 装配。
func NewAssetRepo(db *gorm.DB) *AssetRepo { return &AssetRepo{db: db} }

// FindByID 查询不存在返回 (nil, nil)，由 service 翻译成 B0524。
func (r *AssetRepo) FindByID(ctx context.Context, id uint) (*entity.BiAsset, error) {
	var a entity.BiAsset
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

// List 分页查询，按创建时间倒序（最新上传的排最前，供下拉选择优先展示）。
func (r *AssetRepo) List(ctx context.Context, p pagex.Page, f AssetFilter) ([]entity.BiAsset, int64, error) {
	p.Normalize()

	base := func() *gorm.DB {
		q := r.db.WithContext(ctx).Model(&entity.BiAsset{})
		if kw := strings.TrimSpace(f.Keyword); kw != "" {
			like := "%" + assetLikePattern(kw) + "%"
			q = q.Where("name LIKE ? ESCAPE '\\'", like)
		}
		if kind := strings.TrimSpace(f.Kind); kind != "" {
			q = q.Where("kind = ?", kind)
		}
		return q
	}

	var total int64
	if err := base().Count(&total).Error; err != nil {
		return nil, 0, err
	}

	var list []entity.BiAsset
	if err := base().Order(assetOrderClause(p.Sort)).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, err
	}
	return list, total, nil
}

func (r *AssetRepo) Create(ctx context.Context, a *entity.BiAsset) error {
	return r.db.WithContext(ctx).Create(a).Error
}

// SumSize 现有素材总字节（软删行不计），供 assetStorageMB 配额判定。
func (r *AssetRepo) SumSize(ctx context.Context) (int64, error) {
	var total int64
	err := r.db.WithContext(ctx).Model(&entity.BiAsset{}).
		Select("COALESCE(SUM(size), 0)").Scan(&total).Error
	return total, err
}

// Update 只写显式列。
func (r *AssetRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return r.db.WithContext(ctx).Model(&entity.BiAsset{}).Where("id = ?", id).Updates(fields).Error
}

// Delete 软删除资源，返回是否真的删到行。
func (r *AssetRepo) Delete(ctx context.Context, id uint) (bool, error) {
	res := r.db.WithContext(ctx).Delete(&entity.BiAsset{}, id)
	if res.Error != nil {
		return false, res.Error
	}
	return res.RowsAffected > 0, nil
}

var assetSortColumns = map[string]string{
	"createdAt": "created_at",
	"updatedAt": "updated_at",
	"name":      "name",
	"size":      "size",
	"id":        "id",
}

func assetOrderClause(sort string) string {
	field, dir, _ := strings.Cut(strings.TrimSpace(sort), ":")
	col, ok := assetSortColumns[strings.TrimSpace(field)]
	if !ok {
		return "created_at desc"
	}
	if strings.EqualFold(strings.TrimSpace(dir), "asc") {
		return col + " asc"
	}
	return col + " desc"
}

func assetLikePattern(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}
