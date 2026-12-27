/**
 * RBAC 权限常量字典（前端唯一事实源）
 *
 * 取值必须与后端权限目录（`adminserver/builtin/rbac` 种子 + 各业务模块 Seeds）逐字一致：
 * 列表/查询类动作用 `:list`，页面级权限用其菜单码（如 `system:setting`）。
 * 写成本端自造的名字（`system:user:read` 之类）后端并不存在，非超管角色会被判无权限。
 */

export const PERM = {
  // 仪表盘（后端菜单码即为 dashboard）
  DASHBOARD: 'dashboard',

  // 用户管理
  USER_READ: 'system:user:list',
  USER_CREATE: 'system:user:create',
  USER_UPDATE: 'system:user:update',
  USER_DELETE: 'system:user:delete',
  USER_STATUS: 'system:user:status',
  USER_RESET_PWD: 'system:user:resetPwd',
  USER_ASSIGN_ROLE: 'system:user:assignRole',

  // 角色管理
  ROLE_READ: 'system:role:list',
  ROLE_CREATE: 'system:role:create',
  ROLE_UPDATE: 'system:role:update',
  ROLE_DELETE: 'system:role:delete',
  ROLE_GRANT: 'system:role:grant',

  // 权限与菜单管理
  PERMISSION_READ: 'system:permission:list',

  // 审计日志
  AUDIT_READ: 'system:audit:list',

  // 系统设置
  SYSTEM_SETTING_READ: 'system:setting',
  SYSTEM_SETTING_UPDATE: 'system:setting:update',
} as const;

export type PermCode = (typeof PERM)[keyof typeof PERM];
export type PermCodeLike = PermCode | string;
