package repository

import (
	"context"

	"gorm.io/gorm"

	"kama/backend/pkg/pagex"
	"license/internal/model/entity"
)

// ProductRepo 负责产品表 license_product 的读写。
type ProductRepo struct{ db *gorm.DB }

func NewProductRepo(db *gorm.DB) *ProductRepo { return &ProductRepo{db: db} }

func (r *ProductRepo) Create(ctx context.Context, p *entity.LicenseProduct) error {
	return wrap(r.db.WithContext(ctx).Create(p).Error)
}

func (r *ProductRepo) Update(ctx context.Context, p *entity.LicenseProduct) error {
	return wrap(r.db.WithContext(ctx).Save(p).Error)
}

// UpdateStatus 只改状态列，避免 Save 把并发修改的注册文件覆盖回去。
func (r *ProductRepo) UpdateStatus(ctx context.Context, id uint, status string) error {
	return wrap(r.db.WithContext(ctx).Model(&entity.LicenseProduct{}).Where("id = ?", id).Update("status", status).Error)
}

func (r *ProductRepo) Delete(ctx context.Context, id uint) error {
	return wrap(r.db.WithContext(ctx).Delete(&entity.LicenseProduct{}, "id = ?", id).Error)
}

func (r *ProductRepo) FindByID(ctx context.Context, id uint) (*entity.LicenseProduct, error) {
	var p entity.LicenseProduct
	if err := r.db.WithContext(ctx).First(&p, "id = ?", id).Error; err != nil {
		return nil, wrap(err)
	}
	return &p, nil
}

// FindByCode 按产品编码精确查找；未命中返回 ErrNotFound。
func (r *ProductRepo) FindByCode(ctx context.Context, code string) (*entity.LicenseProduct, error) {
	var p entity.LicenseProduct
	if err := r.db.WithContext(ctx).First(&p, "code = ?", code).Error; err != nil {
		return nil, wrap(err)
	}
	return &p, nil
}

// CountByCode 返回同编码产品数（含软删记录，唯一索引不随软删释放，入库前用它预检）。
func (r *ProductRepo) CountByCode(ctx context.Context, code string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Unscoped().Model(&entity.LicenseProduct{}).Where("code = ?", code)
	if excludeID != 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, wrap(q.Count(&n).Error)
}

// List 分页查询：code/name 模糊、status 精确；默认更新时间倒序。
func (r *ProductRepo) List(ctx context.Context, p pagex.Page, keyword, status string) ([]entity.LicenseProduct, int64, error) {
	q := r.db.WithContext(ctx).Model(&entity.LicenseProduct{})
	if status != "" {
		q = q.Where("status = ?", status)
	}
	if keyword != "" {
		kw := like(keyword)
		q = q.Where("(code LIKE ? OR name LIKE ?)", kw, kw)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, wrap(err)
	}
	var list []entity.LicenseProduct
	order := p.Order()
	if order == "" {
		order = "updated_at desc"
	}
	if err := q.Order(order).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, wrap(err)
	}
	return list, total, nil
}

// ListAll 返回全部产品（含停用），按编码升序。产品数量小，不分页；
// 签发下拉、授权列表的产品筛选与版本名翻译都从这里取。
func (r *ProductRepo) ListAll(ctx context.Context) ([]entity.LicenseProduct, error) {
	var list []entity.LicenseProduct
	err := r.db.WithContext(ctx).Order("code asc").Find(&list).Error
	return list, wrap(err)
}

// FindByIDs 批量按主键取产品（含软删记录：授权列表回填产品名时，产品被删后历史授权仍要显示名称）。
func (r *ProductRepo) FindByIDs(ctx context.Context, ids []uint) (map[uint]entity.LicenseProduct, error) {
	out := make(map[uint]entity.LicenseProduct, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	var list []entity.LicenseProduct
	if err := r.db.WithContext(ctx).Unscoped().Where("id IN ?", ids).Find(&list).Error; err != nil {
		return nil, wrap(err)
	}
	for i := range list {
		out[list[i].ID] = list[i]
	}
	return out, nil
}

// CountAll 产品总数（工作台统计）。
func (r *ProductRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	return n, wrap(r.db.WithContext(ctx).Model(&entity.LicenseProduct{}).Count(&n).Error)
}
