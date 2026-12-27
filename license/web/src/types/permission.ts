/**
 * 授权管理系统权限编码常量 —— 与后端权限目录逐字一致（框架内建码 + 授权域码）。
 *
 * 契约见 `license/docs/02-api-contract.md` §12；后端模块 Seeds 以同一张表写入 sys_permission。
 * 路由守卫、菜单显隐、按钮显隐只允许引用这里，禁止散落字符串字面量。
 */
export const PERM = {
  // 工作台（框架内建菜单码）
  DASHBOARD: 'dashboard',

  // 产品域
  PRODUCT_LIST: 'product:list',
  PRODUCT_CREATE: 'product:create',
  PRODUCT_UPDATE: 'product:update',
  PRODUCT_DELETE: 'product:delete',

  // 客户域
  CUSTOMER_LIST: 'customer:list',
  CUSTOMER_CREATE: 'customer:create',
  CUSTOMER_UPDATE: 'customer:update',
  CUSTOMER_DELETE: 'customer:delete',

  // 授权域
  LICENSE_LIST: 'license:list',
  LICENSE_SIGN: 'license:sign',
  LICENSE_DOWNLOAD: 'license:download',
  LICENSE_REVOKE: 'license:revoke',
  LICENSE_DELETE: 'license:delete',

  // 密钥域
  KEY_READ: 'key:read',
  KEY_ROTATE: 'key:rotate',

  // 系统管理（框架内建）
  USER_READ: 'system:user:list',
  USER_CREATE: 'system:user:create',
  USER_UPDATE: 'system:user:update',
  USER_DELETE: 'system:user:delete',
  USER_STATUS: 'system:user:status',
  USER_RESET_PWD: 'system:user:resetPwd',
  USER_ASSIGN_ROLE: 'system:user:assignRole',
  ROLE_READ: 'system:role:list',
  ROLE_CREATE: 'system:role:create',
  ROLE_UPDATE: 'system:role:update',
  ROLE_DELETE: 'system:role:delete',
  ROLE_GRANT: 'system:role:grant',
  PERMISSION_READ: 'system:permission:list',
  AUDIT_READ: 'system:audit:list',
  SYSTEM_SETTING: 'system:setting',
  SYSTEM_SETTING_UPDATE: 'system:setting:update',
} as const;

export type PermCode = (typeof PERM)[keyof typeof PERM];
/** usePermission().has 接受的形态：单个编码或编码数组（任一命中） */
export type PermCodeLike = PermCode | PermCode[];
