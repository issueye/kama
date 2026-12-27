package rbac

import (
	"context"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/pagex"
	"gorm.io/gorm"
)

// RoleRepo 负责 sys_role 的读写。
type RoleRepo struct {
	db *gorm.DB
}

func NewRoleRepo(db *gorm.DB) *RoleRepo {
	return &RoleRepo{db: db}
}

func (r *RoleRepo) FindByID(ctx context.Context, id uint) (*entity.SysRole, error) {
	var role entity.SysRole
	if err := r.db.WithContext(ctx).First(&role, id).Error; err != nil {
		return nil, repository.Wrap(err)
	}
	return &role, nil
}

func (r *RoleRepo) FindByCode(ctx context.Context, code string) (*entity.SysRole, error) {
	var role entity.SysRole
	if err := r.db.WithContext(ctx).Where("code = ?", code).First(&role).Error; err != nil {
		return nil, repository.Wrap(err)
	}
	return &role, nil
}

// CountByCode 统计同 code 角色数。
func (r *RoleRepo) CountByCode(ctx context.Context, code string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Unscoped().Model(&entity.SysRole{}).Where("code = ?", code)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, repository.Wrap(q.Count(&n).Error)
}

// List 分页查询：code/name 模糊、status 精确。
func (r *RoleRepo) List(ctx context.Context, p pagex.Page, code, name string, status *int) ([]entity.SysRole, int64, error) {
	q := r.db.WithContext(ctx).Model(&entity.SysRole{})
	if code != "" {
		q = q.Where("code LIKE ?", repository.Like(code))
	}
	if name != "" {
		q = q.Where("name LIKE ?", repository.Like(name))
	}
	if status != nil {
		q = q.Where("status = ?", *status)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, repository.Wrap(err)
	}
	var list []entity.SysRole
	order := p.Order()
	if order == "" {
		order = "sort asc, id asc"
	}
	if err := q.Order(order).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, repository.Wrap(err)
	}
	return list, total, nil
}

// ListAll 返回全部启用角色（下拉选项用）。
func (r *RoleRepo) ListAll(ctx context.Context) ([]entity.SysRole, error) {
	var list []entity.SysRole
	err := r.db.WithContext(ctx).Where("status = ?", entity.StatusEnabled).
		Order("sort asc, id asc").Find(&list).Error
	return list, repository.Wrap(err)
}

// ListCodesByIDs 返回一组角色 id 的启用角色 code。
func (r *RoleRepo) ListCodesByIDs(ctx context.Context, ids []uint) ([]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var codes []string
	err := r.db.WithContext(ctx).Model(&entity.SysRole{}).
		Where("id IN ? AND status = ?", ids, entity.StatusEnabled).
		Order("sort asc, id asc").
		Pluck("code", &codes).Error
	return codes, repository.Wrap(err)
}

// Create 写入角色。
func (r *RoleRepo) Create(ctx context.Context, role *entity.SysRole) error {
	return repository.Wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		requested := role.Status
		if err := tx.Create(role).Error; err != nil {
			return err
		}
		if role.Status != requested {
			if err := tx.Model(&entity.SysRole{}).Where("id = ?", role.ID).
				Update("status", requested).Error; err != nil {
				return err
			}
			role.Status = requested
		}
		return nil
	}))
}

// Update 按列名增量更新。
func (r *RoleRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return repository.Wrap(r.db.WithContext(ctx).Model(&entity.SysRole{}).
		Where("id = ?", id).Updates(fields).Error)
}

// Delete 软删角色，并在同一事务内物理清除 sys_role_permission 关联。
func (r *RoleRepo) Delete(ctx context.Context, id uint) error {
	return repository.Wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("role_id = ?", id).Delete(&entity.SysRolePermission{}).Error; err != nil {
			return err
		}
		return tx.Delete(&entity.SysRole{}, id).Error
	}))
}

// CountUsers 统计引用该角色的用户数。
func (r *RoleRepo) CountUsers(ctx context.Context, roleID uint) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.SysUserRole{}).
		Where("role_id = ?", roleID).Count(&n).Error
	return n, repository.Wrap(err)
}

// CountAll 统计未删除角色总数。
func (r *RoleRepo) CountAll(ctx context.Context) (int64, error) {
	var n int64
	return n, repository.Wrap(r.db.WithContext(ctx).Model(&entity.SysRole{}).Count(&n).Error)
}
