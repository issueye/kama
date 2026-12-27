package entity

// 枚举常量集中在此，避免各层散落魔法字面量。

// 权限点类型（sys_permission.type）。catalog 仅作菜单分组无路由，action 同时是接口权限点。
const (
	PermTypeCatalog = "catalog"
	PermTypeMenu    = "menu"
	PermTypeAction  = "action"
)

// 通用启停状态，对应 sys_* 的 status int 列（1=启用，0=禁用）。
const (
	StatusDisabled int = 0
	StatusEnabled  int = 1
)

// 内置角色 code：builtin=true 禁止删除、code 禁止修改；admin 在权限中间件短路放行。
const (
	RoleAdmin    = "admin"
	RoleOperator = "operator"
	RoleViewer   = "viewer"
)

// SuperAdminID 内置超管账号 ID，禁止删除与禁用。
const SuperAdminID uint = 1
