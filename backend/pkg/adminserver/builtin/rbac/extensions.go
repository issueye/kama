package rbac

import "context"

// UserOrgUnitValidator 由宿主注册，用于校验用户归属的组织单元是否存在。
// 框架不假定组织单元的表名或主键类型；deptId=0 表示未分配，框架直接放行。
// 未注册校验器时，deptId 非零会被拒绝，避免通用宿主写入无法解析的悬空归属。
type UserOrgUnitValidator interface {
	UserOrgUnitExists(ctx context.Context, deptID uint) (bool, error)
}

// PermissionScope 由宿主注册，用于解析权限节点的归属服务。
// serviceId=0 始终表示平台通用节点，不调用本接口。
// 三个方法分别服务于 CRUD 存在性校验、管理树名称补齐与普通用户授权过滤。
type PermissionScope interface {
	PermissionScopeExists(ctx context.Context, serviceID uint) (bool, error)
	PermissionScopeName(ctx context.Context, serviceID uint) (string, error)
	PermissionScopeEnabled(ctx context.Context, serviceID uint) (bool, error)
}
