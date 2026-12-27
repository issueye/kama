package repository

import (
	"context"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	adminentity "kama/backend/pkg/adminserver/model/entity"
)

// DeptRepo 负责 sys_dept 的全部读写与树构建。
type DeptRepo struct{ db *gorm.DB }

func NewDeptRepo(db *gorm.DB) *DeptRepo { return &DeptRepo{db: db} }

// ListAll 返回全部未删除部门，排序固定为 parent_id → sort → id：
// 树构建依赖"父先于子出现"，这个排序保证建树是单趟可用的（同 PermissionRepo.ListAll）。
func (r *DeptRepo) ListAll(ctx context.Context) ([]entity.SysDept, error) {
	var list []entity.SysDept
	err := r.db.WithContext(ctx).Order("parent_id asc, sort asc, id asc").Find(&list).Error
	return list, wrap(err)
}

func (r *DeptRepo) FindByID(ctx context.Context, id uint) (*entity.SysDept, error) {
	var d entity.SysDept
	if err := r.db.WithContext(ctx).First(&d, id).Error; err != nil {
		return nil, wrap(err)
	}
	return &d, nil
}

// CountByName 统计同级同名部门数（兄弟重名校验）。业务名不设数据库唯一索引，
// 软删后允许复用，因此不用 Unscoped（同 bi_datasource.name 规则）。
func (r *DeptRepo) CountByName(ctx context.Context, parentID uint, name string, excludeID uint) (int64, error) {
	var n int64
	q := r.db.WithContext(ctx).Model(&entity.SysDept{}).
		Where("parent_id = ? AND name = ?", parentID, name)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	return n, wrap(q.Count(&n).Error)
}

// CountChildren 统计未删除的子部门数（删除前 B0529 校验）。
func (r *DeptRepo) CountChildren(ctx context.Context, id uint) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&entity.SysDept{}).
		Where("parent_id = ?", id).Count(&n).Error
	return n, wrap(err)
}

// CountUsers 统计归属该部门的账号数（删除前 B0530 校验）。
// 只统计有效账号：已被软删的账号不应永久锁死一个部门。
func (r *DeptRepo) CountUsers(ctx context.Context, id uint) (int64, error) {
	var n int64
	err := r.db.WithContext(ctx).Model(&adminentity.SysUser{}).
		Where("dept_id = ?", id).Count(&n).Error
	return n, wrap(err)
}

// Create 写入部门。status 列带 default:1，禁用态插入前后快照补写（见 UserRepo.Create 注释）。
func (r *DeptRepo) Create(ctx context.Context, d *entity.SysDept) error {
	return wrap(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		requested := d.Status
		if err := tx.Create(d).Error; err != nil {
			return err
		}
		if d.Status != requested {
			if err := tx.Model(&entity.SysDept{}).Where("id = ?", d.ID).
				Update("status", requested).Error; err != nil {
				return err
			}
			d.Status = requested
		}
		return nil
	}))
}

// Update 按列名增量更新，理由同 UserRepo.Update。
func (r *DeptRepo) Update(ctx context.Context, id uint, fields map[string]any) error {
	if len(fields) == 0 {
		return nil
	}
	return wrap(r.db.WithContext(ctx).Model(&entity.SysDept{}).
		Where("id = ?", id).Updates(fields).Error)
}

func (r *DeptRepo) Delete(ctx context.Context, id uint) error {
	return wrap(r.db.WithContext(ctx).Delete(&entity.SysDept{}, id).Error)
}

// DeptTreeNode 是部门树的裸节点：实体 + 子节点，出参结构由 service 层映射。
type DeptTreeNode struct {
	Dept     entity.SysDept
	Children []DeptTreeNode
}

// deptNode 是建树过程中的指针形态，保证"父挂子"的修改对所有上层引用可见。
type deptNode struct {
	dept     entity.SysDept
	children []*deptNode
}

// BuildDeptTree 按 parent_id 组树。输入必须已按 parent_id/sort/id 升序（ListAll 保证）；
// 父节点缺失的孤儿节点提升为根，脏数据不至于丢节点（同 BuildPermissionTree 语义）。
func BuildDeptTree(list []entity.SysDept) []DeptTreeNode {
	nodes := make([]*deptNode, 0, len(list))
	index := make(map[uint]*deptNode, len(list))
	for _, d := range list {
		n := &deptNode{dept: d}
		nodes = append(nodes, n)
		index[d.ID] = n
	}

	roots := make([]*deptNode, 0, len(list))
	for _, n := range nodes {
		parent, ok := index[n.dept.ParentID]
		if n.dept.ParentID == 0 || !ok || parent == n {
			roots = append(roots, n)
			continue
		}
		parent.children = append(parent.children, n)
	}

	out := make([]DeptTreeNode, 0, len(roots))
	for _, root := range roots {
		out = append(out, root.toNode())
	}
	return out
}

func (t *deptNode) toNode() DeptTreeNode {
	node := DeptTreeNode{Dept: t.dept, Children: []DeptTreeNode{}}
	for _, child := range t.children {
		node.Children = append(node.Children, child.toNode())
	}
	return node
}
