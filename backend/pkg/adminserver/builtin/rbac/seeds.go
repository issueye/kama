package rbac

import (
	"fmt"

	"kama/backend/pkg/adminserver/model/entity"
	"gorm.io/gorm"
)

type permSpec struct {
	code   string
	name   string
	typ    string
	route  string
	icon   string
	sort   int
	parent string
}

type roleSpec struct {
	code      string
	name      string
	remark    string
	sort      int
	permCodes []string
}

var permissionSpecs = []permSpec{
	// 工作台（顶级菜单）
	{code: "dashboard", name: "工作台", typ: entity.PermTypeMenu, route: "/dashboard", icon: "home", sort: 1},

	// 系统管理（目录）
	{code: "system", name: "系统管理", typ: entity.PermTypeCatalog, route: "/system", icon: "settings", sort: 90},
	{code: "system:user", name: "用户管理", typ: entity.PermTypeMenu, route: "/system/user", icon: "users", sort: 10, parent: "system"},
	{code: "system:user:list", name: "查询用户", typ: entity.PermTypeAction, sort: 1, parent: "system:user"},
	{code: "system:user:create", name: "新增用户", typ: entity.PermTypeAction, sort: 2, parent: "system:user"},
	{code: "system:user:update", name: "修改用户", typ: entity.PermTypeAction, sort: 3, parent: "system:user"},
	{code: "system:user:delete", name: "删除用户", typ: entity.PermTypeAction, sort: 4, parent: "system:user"},
	{code: "system:user:status", name: "启停用户", typ: entity.PermTypeAction, sort: 5, parent: "system:user"},
	{code: "system:user:resetPwd", name: "重置口令", typ: entity.PermTypeAction, sort: 6, parent: "system:user"},
	{code: "system:user:assignRole", name: "分配角色", typ: entity.PermTypeAction, sort: 7, parent: "system:user"},

	{code: "system:role", name: "角色管理", typ: entity.PermTypeMenu, route: "/system/role", icon: "role", sort: 20, parent: "system"},
	{code: "system:role:list", name: "查询角色", typ: entity.PermTypeAction, sort: 1, parent: "system:role"},
	{code: "system:role:create", name: "新增角色", typ: entity.PermTypeAction, sort: 2, parent: "system:role"},
	{code: "system:role:update", name: "修改角色", typ: entity.PermTypeAction, sort: 3, parent: "system:role"},
	{code: "system:role:delete", name: "删除角色", typ: entity.PermTypeAction, sort: 4, parent: "system:role"},
	{code: "system:role:grant", name: "角色授权", typ: entity.PermTypeAction, sort: 5, parent: "system:role"},

	{code: "system:permission", name: "权限管理", typ: entity.PermTypeMenu, route: "/system/permission", icon: "permission", sort: 30, parent: "system"},
	{code: "system:permission:list", name: "查询权限", typ: entity.PermTypeAction, sort: 1, parent: "system:permission"},
	{code: "system:permission:create", name: "新增权限节点", typ: entity.PermTypeAction, sort: 2, parent: "system:permission"},
	{code: "system:permission:update", name: "修改权限节点", typ: entity.PermTypeAction, sort: 3, parent: "system:permission"},
	{code: "system:permission:delete", name: "删除权限节点", typ: entity.PermTypeAction, sort: 4, parent: "system:permission"},

	{code: "system:audit", name: "审计日志", typ: entity.PermTypeMenu, route: "/system/audit", icon: "audit", sort: 40, parent: "system"},
	{code: "system:audit:list", name: "查询审计", typ: entity.PermTypeAction, sort: 1, parent: "system:audit"},

	{code: "system:setting", name: "系统设置", typ: entity.PermTypeMenu, route: "/system/setting", icon: "settings", sort: 50, parent: "system"},
	{code: "system:setting:update", name: "修改设置", typ: entity.PermTypeAction, sort: 1, parent: "system:setting"},
}

func allPermCodes() []string {
	out := make([]string, 0, len(permissionSpecs))
	for _, s := range permissionSpecs {
		out = append(out, s.code)
	}
	return out
}

func SeedRbac(db *gorm.DB) error {
	permIDs, err := seedPermissions(db)
	if err != nil {
		return err
	}

	roleSpecs := []roleSpec{
		{code: entity.RoleAdmin, name: "超级管理员", remark: "拥有全站全部权限（内置）", sort: 10, permCodes: allPermCodes()},
		{code: entity.RoleOperator, name: "运营人员", remark: "基础运维管理（内置）", sort: 20, permCodes: []string{"dashboard", "system", "system:user", "system:user:list", "system:audit", "system:audit:list"}},
		{code: entity.RoleViewer, name: "观察者", remark: "只读查看（内置）", sort: 30, permCodes: []string{"dashboard", "system", "system:audit", "system:audit:list"}},
	}

	return seedRoles(db, permIDs, roleSpecs)
}

func seedPermissions(db *gorm.DB) (map[string]uint, error) {
	existing, err := loadPermissionIDs(db)
	if err != nil {
		return nil, err
	}

	for _, spec := range permissionSpecs {
		if _, ok := existing[spec.code]; ok {
			continue
		}
		parentID := existing[spec.parent]

		row := entity.SysPermission{
			ParentID: parentID,
			Name:     spec.name,
			Code:     spec.code,
			Type:     spec.typ,
			Route:    spec.route,
			Icon:     spec.icon,
			Sort:     spec.sort,
			Status:   entity.StatusEnabled,
		}
		if err := db.Create(&row).Error; err != nil {
			return nil, fmt.Errorf("rbac: 写入权限 %s 失败: %w", spec.code, err)
		}
		existing[spec.code] = row.ID
	}
	return existing, nil
}

func loadPermissionIDs(db *gorm.DB) (map[string]uint, error) {
	type row struct {
		ID   uint
		Code string
	}
	var rows []row
	if err := db.Unscoped().Model(&entity.SysPermission{}).Select("id, code").Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("rbac: 读取权限清单失败: %w", err)
	}
	out := make(map[string]uint, len(rows))
	for _, r := range rows {
		out[r.Code] = r.ID
	}
	return out, nil
}

func seedRoles(db *gorm.DB, permIDs map[string]uint, roleSpecs []roleSpec) error {
	for _, spec := range roleSpecs {
		roleID, err := ensureRole(db, spec)
		if err != nil {
			return err
		}
		if err := grantMissingPermissions(db, roleID, spec.permCodes, permIDs); err != nil {
			return err
		}
	}
	return nil
}

func ensureRole(db *gorm.DB, spec roleSpec) (uint, error) {
	var role entity.SysRole
	err := db.Unscoped().Where("code = ?", spec.code).First(&role).Error
	switch {
	case err == nil:
		return role.ID, nil
	case err != gorm.ErrRecordNotFound:
		return 0, fmt.Errorf("rbac: 读取角色 %s 失败: %w", spec.code, err)
	}

	role = entity.SysRole{
		Code:    spec.code,
		Name:    spec.name,
		Remark:  spec.remark,
		Sort:    spec.sort,
		Status:  entity.StatusEnabled,
		Builtin: true,
	}
	if err := db.Create(&role).Error; err != nil {
		return 0, fmt.Errorf("rbac: 写入角色 %s 失败: %w", spec.code, err)
	}
	return role.ID, nil
}

func grantMissingPermissions(db *gorm.DB, roleID uint, codes []string, permIDs map[string]uint) error {
	granted := make(map[uint]struct{}, len(codes))
	var existing []uint
	if err := db.Model(&entity.SysRolePermission{}).
		Where("role_id = ?", roleID).Pluck("permission_id", &existing).Error; err != nil {
		return fmt.Errorf("rbac: 读取角色 %d 授权失败: %w", roleID, err)
	}
	for _, id := range existing {
		granted[id] = struct{}{}
	}

	toInsert := make([]entity.SysRolePermission, 0, len(codes))
	for _, code := range codes {
		pid, ok := permIDs[code]
		if !ok {
			continue
		}
		if _, exists := granted[pid]; !exists {
			toInsert = append(toInsert, entity.SysRolePermission{RoleID: roleID, PermissionID: pid})
		}
	}
	if len(toInsert) > 0 {
		if err := db.CreateInBatches(&toInsert, 200).Error; err != nil {
			return fmt.Errorf("rbac: 补齐角色 %d 授权失败: %w", roleID, err)
		}
	}
	return nil
}
