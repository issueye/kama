package rbac

import (
	"context"
	"time"

	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/pagex"
)

// UserRepo 负责 sys_user 与 sys_user_role 的读写。
type UserRepo struct {
	db *gorm.DB
}

func NewUserRepo(db *gorm.DB) *UserRepo {
	return &UserRepo{db: db}
}

func (r *UserRepo) FindByID(ctx context.Context, id uint) (*entity.SysUser, error) {
	var u entity.SysUser
	if err := r.db.WithContext(ctx).First(&u, id).Error; err != nil {
		return nil, repository.Wrap(err)
	}
	return &u, nil
}

func (r *UserRepo) FindByUsername(ctx context.Context, username string) (*entity.SysUser, error) {
	var u entity.SysUser
	if err := r.db.WithContext(ctx).Where("username = ?", username).First(&u).Error; err != nil {
		return nil, repository.Wrap(err)
	}
	return &u, nil
}

// CountUsers 统计未删除账号总数（初始化状态判定用）。
func (r *UserRepo) CountUsers(ctx context.Context) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.SysUser{}).Count(&n).Error
	return n, repository.Wrap(err)
}

// CountByUsername 统计同用户名账号数。
func (r *UserRepo) CountByUsername(ctx context.Context, username string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Unscoped().Model(&entity.SysUser{}).Where("username = ?", username)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, repository.Wrap(q.Count(&n).Error)
}

// List 分页查询：username/nickname 模糊、status 精确、roleId/deptId 精确。
func (r *UserRepo) List(ctx context.Context, p pagex.Page, username, nickname string, status *int, roleID, deptID uint) ([]entity.SysUser, int64, error) {
	q := r.db.WithContext(ctx).Model(&entity.SysUser{})
	if username != "" {
		q = q.Where("username LIKE ?", repository.Like(username))
	}
	if nickname != "" {
		q = q.Where("nickname LIKE ?", repository.Like(nickname))
	}
	if status != nil {
		q = q.Where("status = ?", *status)
	}
	if roleID > 0 {
		q = q.Where("id IN (SELECT user_id FROM sys_user_role WHERE role_id = ?)", roleID)
	}
	if deptID > 0 {
		q = q.Where("dept_id = ?", deptID)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, repository.Wrap(err)
	}
	var list []entity.SysUser
	order := p.Order()
	if order == "" {
		order = "id desc"
	}
	if err := q.Order(order).Limit(p.PageSize).Offset(p.Offset()).Find(&list).Error; err != nil {
		return nil, 0, repository.Wrap(err)
	}
	return list, total, nil
}

// ListRolesByUserID 返回用户全部角色。
func (r *UserRepo) ListRolesByUserID(ctx context.Context, userID uint) ([]entity.SysRole, error) {
	var roles []entity.SysRole
	err := r.db.WithContext(ctx).
		Joins("JOIN sys_user_role ur ON ur.role_id = sys_role.id").
		Where("ur.user_id = ?", userID).
		Order("sys_role.sort asc, sys_role.id asc").
		Find(&roles).Error
	return roles, repository.Wrap(err)
}

// ListRoleBriefByUserID 返回用户角色的精简视图（id/code/name）。
func (r *UserRepo) ListRoleBriefByUserID(ctx context.Context, userID uint) ([]entity.SysRole, error) {
	return r.ListRolesByUserID(ctx, userID)
}

// Create 写入账号并绑定角色，同事务完成。
func (r *UserRepo) Create(ctx context.Context, u *entity.SysUser, roleIDs []uint) error {
	return repository.Wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		requested := u.Status
		if err := tx.Create(u).Error; err != nil {
			return err
		}
		if u.Status != requested {
			if err := tx.Model(&entity.SysUser{}).Where("id = ?", u.ID).
				Update("status", requested).Error; err != nil {
				return err
			}
			u.Status = requested
		}
		return bindUserRolesTx(tx, u.ID, roleIDs)
	}))
}

// Update 按列名增量更新。
func (r *UserRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return repository.Wrap(r.db.WithContext(ctx).Model(&entity.SysUser{}).
		Where("id = ?", id).Updates(fields).Error)
}

// UpdatePassword 单独更新口令。
func (r *UserRepo) UpdatePassword(ctx context.Context, id uint, hash string) error {
	return repository.Wrap(r.db.WithContext(ctx).Model(&entity.SysUser{}).
		Where("id = ?", id).Update("password", hash).Error)
}

func (r *UserRepo) UpdateLastLogin(ctx context.Context, id uint, at time.Time) error {
	return repository.Wrap(r.db.WithContext(ctx).Model(&entity.SysUser{}).
		Where("id = ?", id).Update("last_login_at", at).Error)
}

// AssignRoles 全量替换用户角色集合（先删后插，同一事务）。
func (r *UserRepo) AssignRoles(ctx context.Context, userID uint, roleIDs []uint) error {
	return repository.Wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("user_id = ?", userID).Delete(&entity.SysUserRole{}).Error; err != nil {
			return err
		}
		return bindUserRolesTx(tx, userID, roleIDs)
	}))
}

func bindUserRolesTx(tx *gorm.DB, userID uint, roleIDs []uint) error {
	if len(roleIDs) == 0 {
		return nil
	}
	links := make([]entity.SysUserRole, 0, len(roleIDs))
	for _, rid := range roleIDs {
		links = append(links, entity.SysUserRole{UserID: userID, RoleID: rid})
	}
	return tx.CreateInBatches(&links, 200).Error
}

// Delete 软删账号，并在同一事务内物理清除 sys_user_role 关联。
func (r *UserRepo) Delete(ctx context.Context, id uint) error {
	return repository.Wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("user_id = ?", id).Delete(&entity.SysUserRole{}).Error; err != nil {
			return err
		}
		return tx.Delete(&entity.SysUser{}, id).Error
	}))
}

// CountUsersByRoleID 统计引用某角色的用户数。
func (r *UserRepo) CountUsersByRoleID(ctx context.Context, roleID uint) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.SysUserRole{}).
		Where("role_id = ?", roleID).Count(&n).Error
	return n, repository.Wrap(err)
}
