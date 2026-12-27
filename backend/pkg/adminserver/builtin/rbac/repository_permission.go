package rbac

import (
	"context"

	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
)

// PermissionRepo 负责 sys_permission 与 sys_role_permission 的全部读写。
type PermissionRepo struct {
	db *gorm.DB
}

func NewPermissionRepo(db *gorm.DB) *PermissionRepo {
	return &PermissionRepo{db: db}
}

// ListAll 返回全部未删除节点，排序固定为 parent_id → sort → id。
func (r *PermissionRepo) ListAll(ctx context.Context) ([]entity.SysPermission, error) {
	return r.ListAllByService(ctx, nil)
}

// ListAllByService 返回管理树节点；serviceID=nil 表示全部，0 表示平台通用。
func (r *PermissionRepo) ListAllByService(ctx context.Context, serviceID *uint) ([]entity.SysPermission, error) {
	var list []entity.SysPermission
	q := r.db.WithContext(ctx).Model(&entity.SysPermission{})
	if serviceID != nil {
		q = q.Where("service_id = ?", *serviceID)
	}
	err := q.Order("parent_id asc, sort asc, id asc").Find(&list).Error
	return list, repository.Wrap(err)
}

func (r *PermissionRepo) FindByID(ctx context.Context, id uint) (*entity.SysPermission, error) {
	var p entity.SysPermission
	if err := r.db.WithContext(ctx).First(&p, id).Error; err != nil {
		return nil, repository.Wrap(err)
	}
	return &p, nil
}

// ListCodesByRoleIDs 取角色集合内的全部权限编码并去重。
func (r *PermissionRepo) ListCodesByRoleIDs(ctx context.Context, roleIDs []uint) ([]string, error) {
	if len(roleIDs) == 0 {
		return nil, nil
	}

	var codes []string
	err := r.db.WithContext(ctx).Table("sys_role_permission AS rp").
		Distinct("p.code").
		Joins("JOIN sys_permission p ON p.id = rp.permission_id AND p.deleted_at IS NULL").
		Where("rp.role_id IN ? AND p.status = ?", roleIDs, entity.StatusEnabled).
		Order("p.code asc").
		Pluck("p.code", &codes).Error
	return codes, repository.Wrap(err)
}

// ListByRoleIDs 取角色已授权且自身启用的全部权限节点，交由 service 层按归属服务过滤。
func (r *PermissionRepo) ListByRoleIDs(ctx context.Context, roleIDs []uint) ([]entity.SysPermission, error) {
	if len(roleIDs) == 0 {
		return nil, nil
	}
	var list []entity.SysPermission
	err := r.db.WithContext(ctx).Model(&entity.SysPermission{}).
		Joins("JOIN sys_role_permission rp ON rp.permission_id = sys_permission.id").
		Where("rp.role_id IN ?", roleIDs).
		Where("sys_permission.status = ?", entity.StatusEnabled).
		Order("sys_permission.id asc").
		Find(&list).Error
	return list, repository.Wrap(err)
}

// ListByRoleIDsAndTypes 取角色可见的目录/菜单节点。
func (r *PermissionRepo) ListByRoleIDsAndTypes(ctx context.Context, roleIDs []uint, types []string) ([]entity.SysPermission, error) {
	if len(roleIDs) == 0 || len(types) == 0 {
		return nil, nil
	}

	var list []entity.SysPermission
	err := r.db.WithContext(ctx).
		Joins("JOIN sys_role_permission rp ON rp.permission_id = sys_permission.id").
		Where("rp.role_id IN ?", roleIDs).
		Where("sys_permission.type IN ?", types).
		Where("sys_permission.status = ?", entity.StatusEnabled).
		Order("sys_permission.parent_id asc, sys_permission.sort asc, sys_permission.id asc").
		Find(&list).Error
	if err != nil {
		return nil, repository.Wrap(err)
	}
	return dedupePermissions(list), nil
}

// ListByTypes 取全站某几类节点（超管菜单用）。
func (r *PermissionRepo) ListByTypes(ctx context.Context, types []string) ([]entity.SysPermission, error) {
	if len(types) == 0 {
		return nil, nil
	}
	var list []entity.SysPermission
	err := r.db.WithContext(ctx).
		Where("type IN ? AND status = ?", types, entity.StatusEnabled).
		Order("parent_id asc, sort asc, id asc").
		Find(&list).Error
	return list, repository.Wrap(err)
}

func dedupePermissions(list []entity.SysPermission) []entity.SysPermission {
	seen := make(map[uint]struct{}, len(list))
	out := make([]entity.SysPermission, 0, len(list))
	for _, p := range list {
		if _, dup := seen[p.ID]; dup {
			continue
		}
		seen[p.ID] = struct{}{}
		out = append(out, p)
	}
	return out
}

// GrantPermissions 全量替换角色权限集合（先删后插，同一事务）。
func (r *PermissionRepo) GrantPermissions(ctx context.Context, roleID uint, permissionIDs []uint) error {
	return repository.Wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("role_id = ?", roleID).Delete(&entity.SysRolePermission{}).Error; err != nil {
			return err
		}
		if len(permissionIDs) == 0 {
			return nil
		}
		links := make([]entity.SysRolePermission, 0, len(permissionIDs))
		for _, pid := range permissionIDs {
			links = append(links, entity.SysRolePermission{RoleID: roleID, PermissionID: pid})
		}
		return tx.CreateInBatches(&links, 200).Error
	}))
}

// ListPermissionIDsByRoleID 返回角色当前授权的权限节点 id。
func (r *PermissionRepo) ListPermissionIDsByRoleID(ctx context.Context, roleID uint) ([]uint, error) {
	var ids []uint
	err := r.db.WithContext(ctx).Model(&entity.SysRolePermission{}).
		Where("role_id = ?", roleID).Order("permission_id asc").Pluck("permission_id", &ids).Error
	return ids, repository.Wrap(err)
}

// CountByIDs 统计传入 id 中实际存在的节点数。
func (r *PermissionRepo) CountByIDs(ctx context.Context, ids []uint) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.SysPermission{}).
		Where("id IN ?", ids).Count(&n).Error
	return n, repository.Wrap(err)
}

// CountByCode 统计同编码节点数；唯一键不随软删释放，预检使用 Unscoped。
func (r *PermissionRepo) CountByCode(ctx context.Context, code string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Unscoped().Model(&entity.SysPermission{}).Where("code = ?", code)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, repository.Wrap(q.Count(&n).Error)
}

// CountChildren 统计未删除的子节点数（删除前校验）。
func (r *PermissionRepo) CountChildren(ctx context.Context, id uint) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.SysPermission{}).
		Where("parent_id = ?", id).Count(&n).Error
	return n, repository.Wrap(err)
}

// Create 写入权限节点，并补写带数据库默认值的 status。
func (r *PermissionRepo) Create(ctx context.Context, permission *entity.SysPermission) error {
	return repository.Wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		requested := permission.Status
		if err := tx.Create(permission).Error; err != nil {
			return err
		}
		if permission.Status != requested {
			if err := tx.Model(&entity.SysPermission{}).Where("id = ?", permission.ID).
				Update("status", requested).Error; err != nil {
				return err
			}
			permission.Status = requested
		}
		return nil
	}))
}

// Update 按列名增量更新权限节点。
func (r *PermissionRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return repository.Wrap(r.db.WithContext(ctx).Model(&entity.SysPermission{}).
		Where("id = ?", id).Updates(fields).Error)
}

// Delete 软删权限节点，并在同一事务内物理清理角色授权。
func (r *PermissionRepo) Delete(ctx context.Context, id uint) error {
	return repository.Wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("permission_id = ?", id).Delete(&entity.SysRolePermission{}).Error; err != nil {
			return err
		}
		return tx.Delete(&entity.SysPermission{}, id).Error
	}))
}

// PermissionTreeNode 是权限树节点：实体 + 子节点。
type PermissionTreeNode struct {
	Permission entity.SysPermission
	Children   []PermissionTreeNode
}

const maxTreeDepth = 32

type treeNode struct {
	perm     entity.SysPermission
	children []*treeNode
}

// BuildPermissionTree 按 parent_id 组树。
func BuildPermissionTree(list []entity.SysPermission) []PermissionTreeNode {
	nodes := make([]*treeNode, 0, len(list))
	index := make(map[uint]*treeNode, len(list))
	for _, p := range list {
		n := &treeNode{perm: p}
		nodes = append(nodes, n)
		index[p.ID] = n
	}

	roots := make([]*treeNode, 0, len(list))
	for _, n := range nodes {
		parent, ok := index[n.perm.ParentID]
		if n.perm.ParentID == 0 || !ok || parent == n {
			roots = append(roots, n)
			continue
		}
		parent.children = append(parent.children, n)
	}

	out := make([]PermissionTreeNode, 0, len(roots))
	for _, root := range roots {
		out = append(out, root.toNode(0))
	}
	return out
}

func (t *treeNode) toNode(depth int) PermissionTreeNode {
	dto := PermissionTreeNode{Permission: t.perm, Children: []PermissionTreeNode{}}
	if depth >= maxTreeDepth {
		return dto
	}
	for _, child := range t.children {
		dto.Children = append(dto.Children, child.toNode(depth+1))
	}
	return dto
}
