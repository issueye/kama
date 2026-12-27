package entity

// 关联表刻意不继承 BaseModel：授权关系没有"软删后恢复"语义。
// 取消授权 / 全量重授权都走物理删除（Unscoped 或裸 DELETE）。

// SysUserRole 用户与角色的多对多关联，联合唯一使重复授权在库层即被拒绝。
type SysUserRole struct {
	ID     uint `gorm:"column:id;primaryKey" json:"id"`
	UserID uint `gorm:"column:user_id;not null;uniqueIndex:uk_user_role" json:"userId"`
	RoleID uint `gorm:"column:role_id;not null;uniqueIndex:uk_user_role;index" json:"roleId"`
}

func (SysUserRole) TableName() string { return "sys_user_role" }

// SysRolePermission 角色与权限点的多对多关联，全量授权由 service 在同一事务内先删后插。
type SysRolePermission struct {
	ID           uint `gorm:"column:id;primaryKey" json:"id"`
	RoleID       uint `gorm:"column:role_id;not null;uniqueIndex:uk_role_perm" json:"roleId"`
	PermissionID uint `gorm:"column:permission_id;not null;uniqueIndex:uk_role_perm;index" json:"permissionId"`
}

func (SysRolePermission) TableName() string { return "sys_role_permission" }
