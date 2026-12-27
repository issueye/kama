package repository

import (
	"context"

	"gorm.io/gorm"

	"kama/backend/pkg/pagex"
	"license/internal/model/entity"
)

// CustomerRepo 负责客户表 license_customer 的读写。
type CustomerRepo struct{ db *gorm.DB }

func NewCustomerRepo(db *gorm.DB) *CustomerRepo { return &CustomerRepo{db: db} }

func (r *CustomerRepo) Create(ctx context.Context, c *entity.LicenseCustomer) error {
	return wrap(r.db.WithContext(ctx).Create(c).Error)
}

func (r *CustomerRepo) Update(ctx context.Context, c *entity.LicenseCustomer) error {
	return wrap(r.db.WithContext(ctx).Save(c).Error)
}

func (r *CustomerRepo) Delete(ctx context.Context, id uint) error {
	return wrap(r.db.WithContext(ctx).Delete(&entity.LicenseCustomer{}, "id = ?", id).Error)
}

func (r *CustomerRepo) FindByID(ctx context.Context, id uint) (*entity.LicenseCustomer, error) {
	var c entity.LicenseCustomer
	if err := r.db.WithContext(ctx).First(&c, "id = ?", id).Error; err != nil {
		return nil, wrap(err)
	}
	return &c, nil
}

// CountByName 返回同名客户数（含软删记录，预检用）。
func (r *CustomerRepo) CountByName(ctx context.Context, name string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Unscoped().Model(&entity.LicenseCustomer{}).Where("name = ?", name)
	if excludeID != 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, wrap(q.Count(&n).Error)
}

// List 分页查询：name/contact 模糊；默认名称升序。
func (r *CustomerRepo) List(ctx context.Context, p pagex.Page, keyword string) ([]entity.LicenseCustomer, int64, error) {
	q := r.db.WithContext(ctx).Model(&entity.LicenseCustomer{})
	if keyword != "" {
		kw := like(keyword)
		q = q.Where("(name LIKE ? OR contact LIKE ?)", kw, kw)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, wrap(err)
	}
	var list []entity.LicenseCustomer
	order := p.Order()
	if order == "" {
		order = "name asc"
	}
	if err := q.Order(order).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, wrap(err)
	}
	return list, total, nil
}

// ListAll 返回全部客户（签发下拉用；按名称排序，数量小不分页）。
func (r *CustomerRepo) ListAll(ctx context.Context) ([]entity.LicenseCustomer, error) {
	var list []entity.LicenseCustomer
	err := r.db.WithContext(ctx).Order("name asc").Find(&list).Error
	return list, wrap(err)
}

// CountAll 客户总数（工作台统计）。
func (r *CustomerRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	return n, wrap(r.db.WithContext(ctx).Model(&entity.LicenseCustomer{}).Count(&n).Error)
}
