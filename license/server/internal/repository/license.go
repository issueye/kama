package repository

import (
	"context"
	"time"

	"gorm.io/gorm"

	"kama/backend/pkg/pagex"
	"license/internal/model/entity"
)

// LicenseRepo 负责已签发授权 license_record 的读写。
type LicenseRepo struct{ db *gorm.DB }

func NewLicenseRepo(db *gorm.DB) *LicenseRepo { return &LicenseRepo{db: db} }

// LicenseFilter 是列表筛选条件；零值字段不参与过滤。
type LicenseFilter struct {
	Keyword    string // licenseId / licensee / notes 模糊
	Edition    string // 精确
	System     string // 产品编码，精确
	Status     string // active / revoked
	CustomerID uint   // 0 = 不过滤
}

// Create 落库一笔签发快照。licenseId 撞唯一索引返回 ErrDuplicate（service 映射 B0512）。
func (r *LicenseRepo) Create(ctx context.Context, rec *entity.SysLicense) error {
	return wrap(r.db.WithContext(ctx).Create(rec).Error)
}

func (r *LicenseRepo) FindByID(ctx context.Context, id string) (*entity.SysLicense, error) {
	var rec entity.SysLicense
	if err := r.db.WithContext(ctx).First(&rec, "id = ?", id).Error; err != nil {
		return nil, wrap(err)
	}
	return &rec, nil
}

// CountByLicenseID 统计同授权编号记录数（入库前查重）。
func (r *LicenseRepo) CountByLicenseID(ctx context.Context, licenseID string, excludeID string) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Model(&entity.SysLicense{}).Where("license_id = ?", licenseID)
	if excludeID != "" {
		q = q.Where("id <> ?", excludeID)
	}
	return n, wrap(q.Count(&n).Error)
}

// List 分页查询；默认签发时间倒序。
func (r *LicenseRepo) List(ctx context.Context, p pagex.Page, f LicenseFilter) ([]entity.SysLicense, int64, error) {
	q := r.db.WithContext(ctx).Model(&entity.SysLicense{})
	q = applyLicenseFilter(q, f)
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, wrap(err)
	}
	var list []entity.SysLicense
	order := p.Order()
	if order == "" {
		order = "created_at desc"
	}
	if err := q.Order(order).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, wrap(err)
	}
	return list, total, nil
}

func applyLicenseFilter(q *gorm.DB, f LicenseFilter) *gorm.DB {
	if f.Edition != "" {
		q = q.Where("edition = ?", f.Edition)
	}
	if f.System != "" {
		q = q.Where("system = ?", f.System)
	}
	if f.Status != "" {
		q = q.Where("status = ?", f.Status)
	}
	if f.CustomerID != 0 {
		q = q.Where("customer_id = ?", f.CustomerID)
	}
	if f.Keyword != "" {
		kw := like(f.Keyword)
		q = q.Where("(license_id LIKE ? OR licensee LIKE ? OR notes LIKE ?)", kw, kw, kw)
	}
	return q
}

// UpdateStatus 流转台账状态（撤销 / 恢复）；只在记录仍处于 from 状态时更新，返回是否命中。
// 带状态前置条件的 UPDATE 天然幂等：并发重复撤销只有一次生效。
func (r *LicenseRepo) UpdateStatus(ctx context.Context, id, from, to string, revokedAt *time.Time, revokedBy, reason string) (bool, error) {
	updates := map[string]any{"status": to}
	switch to {
	case entity.LicenseStatusRevoked:
		updates["revoked_at"] = revokedAt
		updates["revoked_by"] = revokedBy
		updates["revoke_reason"] = reason
	default:
		updates["revoked_at"] = nil
		updates["revoked_by"] = ""
		updates["revoke_reason"] = ""
	}
	res := r.db.WithContext(ctx).Model(&entity.SysLicense{}).
		Where("id = ? AND status = ?", id, from).Updates(updates)
	if res.Error != nil {
		return false, wrap(res.Error)
	}
	return res.RowsAffected == 1, nil
}

// Delete 删除一笔授权记录。
func (r *LicenseRepo) Delete(ctx context.Context, id string) error {
	return wrap(r.db.WithContext(ctx).Delete(&entity.SysLicense{}, "id = ?", id).Error)
}

// ListAll 返回全部授权记录（工作台统计用；离线签发场景数据量小，内存聚合足够）。
func (r *LicenseRepo) ListAll(ctx context.Context) ([]entity.SysLicense, error) {
	var list []entity.SysLicense
	err := r.db.WithContext(ctx).Order("created_at desc").Find(&list).Error
	return list, wrap(err)
}

// Count 统计授权总数。
func (r *LicenseRepo) Count(ctx context.Context) (int64, error) {
	var n int64
	return n, wrap(r.db.WithContext(ctx).Model(&entity.SysLicense{}).Count(&n).Error)
}

// CountByProduct 按产品统计授权数（删除产品前的引用检查、列表上的 licenseCount）。
func (r *LicenseRepo) CountByProduct(ctx context.Context, productID uint) (int64, error) {
	var n int64
	return n, wrap(r.db.WithContext(ctx).Model(&entity.SysLicense{}).Where("product_id = ?", productID).Count(&n).Error)
}

// CountByCustomer 按客户统计授权数（删除客户前的引用检查、列表上的 licenseCount）。
func (r *LicenseRepo) CountByCustomer(ctx context.Context, customerID uint) (int64, error) {
	var n int64
	return n, wrap(r.db.WithContext(ctx).Model(&entity.SysLicense{}).Where("customer_id = ?", customerID).Count(&n).Error)
}

// CountByProducts 批量统计各产品的授权数（产品列表一次查询补齐，避免 N+1）。
func (r *LicenseRepo) CountByProducts(ctx context.Context, ids []uint) (map[uint]int64, error) {
	out := make(map[uint]int64, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	var rows []struct {
		ProductID uint
		N         int64
	}
	err := r.db.WithContext(ctx).Model(&entity.SysLicense{}).
		Select("product_id, count(*) as n").Where("product_id IN ?", ids).Group("product_id").Scan(&rows).Error
	if err != nil {
		return nil, wrap(err)
	}
	for _, row := range rows {
		out[row.ProductID] = row.N
	}
	return out, nil
}

// CountByCustomers 批量统计各客户的授权数（客户列表一次查询补齐）。
func (r *LicenseRepo) CountByCustomers(ctx context.Context, ids []uint) (map[uint]int64, error) {
	out := make(map[uint]int64, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	var rows []struct {
		CustomerID uint
		N          int64
	}
	err := r.db.WithContext(ctx).Model(&entity.SysLicense{}).
		Select("customer_id, count(*) as n").Where("customer_id IN ?", ids).Group("customer_id").Scan(&rows).Error
	if err != nil {
		return nil, wrap(err)
	}
	for _, row := range rows {
		out[row.CustomerID] = row.N
	}
	return out, nil
}

// FindCustomers 批量取客户（授权列表回填 customer 摘要）。
func (r *LicenseRepo) FindCustomers(ctx context.Context, ids []uint) (map[uint]entity.LicenseCustomer, error) {
	out := make(map[uint]entity.LicenseCustomer, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	var list []entity.LicenseCustomer
	if err := r.db.WithContext(ctx).Unscoped().Where("id IN ?", ids).Find(&list).Error; err != nil {
		return nil, wrap(err)
	}
	for i := range list {
		out[list[i].ID] = list[i]
	}
	return out, nil
}
