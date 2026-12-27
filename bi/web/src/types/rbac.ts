/**
 * RBAC 契约类型 —— 逐字段对齐 DOC-04 §1.4 / §2.3 / §3.2 / §3.3 / §3.4。
 * 涵盖用户（User）、角色（Role）、权限节点（PermissionNode）三组实体及其 Req/Resp。
 */
import type { EnableStatus, PageQuery, Rfc3339 } from './common';

/* ============================== 权限节点 ============================== */

/**
 * DOC-04 §1.4 / §2.3：权限点类型。
 * - catalog：目录节点，只用于侧栏分组（如 system、bi）
 * - menu：菜单节点，对应一条可路由的页面（如 system:user → /system/user）
 * - action：操作权限点，不出现在菜单里（如 system:user:create），驱动按钮显隐
 */
export type PermissionType = 'catalog' | 'menu' | 'action';

/**
 * DOC-04 §2.3 菜单树节点结构。
 * 同一结构同时用于 GET /api/auth/menus（已过滤 action）与 GET /api/permissions/tree（含 action，§3.4）。
 */
export interface PermissionNode {
  /** int64 主键 */
  id: number;
  /** 父节点 id；根节点为 0 */
  parentId: number;
  /** 显示名称，如「用户管理」 */
  name: string;
  /** 权限编码，见 types/permission.ts 的 PERM 表（唯一事实源） */
  code: string;
  /** 节点类型 */
  type: PermissionType;
  /** 前端路由路径；action 节点为空串 */
  route: string;
  /** 图标标识名，仅存标识；名称→图标的映射表在 src/router/menu.ts 维护 */
  icon: string;
  /** 同级排序，越小越靠前 */
  sort: number;
  /** 1=启用 0=禁用；禁用节点后端不会下发到 /api/auth/menus */
  status: EnableStatus;
  /** 子节点，叶子节点为空数组（不会是 null） */
  children: PermissionNode[];
}

/** DOC-04 §3.4 POST /api/permissions 请求体（不含 id，服务端生成） */
export interface PermissionCreateReq {
  /** 父节点 id，挂在根下传 0 */
  parentId: number;
  name: string;
  /** 权限编码，重复返回 A0440 */
  code: string;
  type: PermissionType;
  /** 菜单节点必填路由；catalog/action 传空串 */
  route: string;
  /** 图标标识名，无图标传空串 */
  icon: string;
  sort: number;
}

/** DOC-04 §3.4 PUT /api/permissions/{id} 请求体（全量提交，code 可改，改重复返回 A0440） */
export type PermissionUpdateReq = PermissionCreateReq;

/** DOC-04 §3.4 GET /api/permissions/tree 响应体（含 action，供授权树勾选与权限维护页） */
export interface PermissionTreeResp {
  tree: PermissionNode[];
}

/* ============================== 角色 ============================== */

/**
 * DOC-04 §3.3 角色实体。
 * builtin=true 的内置角色（admin/developer/viewer）code 不可修改、不可删除，但权限集合可调整。
 */
export interface Role {
  id: number;
  /** 角色编码，创建后若为内置角色则锁定 */
  code: string;
  /** 角色显示名 */
  name: string;
  /** 备注说明 */
  remark: string;
  /** 1=启用 0=禁用 */
  status: EnableStatus;
  /** 排序，越小越靠前 */
  sort: number;
  /** 是否内置角色：决定是否允许删除与改码 */
  builtin: boolean;
  /** 已分配该角色的用户数，>0 时删除返回 A0431 */
  userCount: number;
  createdAt: Rfc3339;
}

/** DOC-04 §3.1 #10 GET /api/roles 查询参数（分页 + 名称/编码模糊 + 状态） */
export interface RoleListReq extends PageQuery {
  name?: string;
  code?: string;
  status?: EnableStatus;
}

/**
 * DOC-04 §3.3 POST / PUT /api/roles 请求体。
 * permissionIds 可选，若提供等同 #16 的全量授权（一次请求完成建角色+授权）。
 */
export interface RoleSaveReq {
  code: string;
  name: string;
  remark: string;
  status: EnableStatus;
  sort: number;
  /** 权限节点 id 全量集合；省略表示不改动该角色的现有权限 */
  permissionIds?: number[];
}

/** DOC-04 §3.1 #11 GET /api/roles/options 下拉项（仅需登录，供用户表单的角色选择器） */
export interface RoleOption {
  id: number;
  code: string;
  name: string;
}

/** DOC-04 §3.3 PUT /api/roles/{id}/permissions 请求体：全量提交，未列出的授权即撤销 */
export interface RoleGrantReq {
  permissionIds: number[];
}

/** DOC-04 §3.3 GET /api/roles/{id}/permissions 响应体：已授权的权限节点 id */
export interface RolePermissionsResp {
  permissionIds: number[];
}

/* ============================== 用户 ============================== */

/**
 * 角色的内嵌精简视图。
 * 出现在两处：DOC-04 §3.2 用户列表项的 roles[]，以及 #22 用户详情同结构。
 */
export interface RoleBrief {
  id: number;
  code: string;
  name: string;
}

/**
 * DOC-04 §3.2 用户实体（列表项与详情共用同一结构）。
 * 契约明确：响应中不含 password 的任何形态（既无哈希也无掩码）。
 */
export interface User {
  id: number;
  username: string;
  nickname: string;
  email: string;
  phone: string;
  /** 头像 URL，可为空串 */
  avatar: string;
  /** 归属部门 id，0 表示未分配（DOC-04 §3.18） */
  deptId: number;
  /** 1=启用 0=禁用；禁用后下次请求即 401 */
  status: EnableStatus;
  /** 该用户拥有的角色集合，未分配时为空数组 */
  roles: RoleBrief[];
  /** 最近一次登录时间，从未登录过时为 null */
  lastLoginAt: Rfc3339 | null;
  createdAt: Rfc3339;
}

/** DOC-04 §3.2 GET /api/users 查询参数：username 模糊、status 精确、roleId 反查 */
export interface UserListReq extends PageQuery {
  /** 用户名模糊匹配 */
  username?: string;
  /** 昵称模糊匹配 */
  nickname?: string;
  status?: EnableStatus;
  /** 按角色反查 */
  roleId?: number;
  /** 按部门精确过滤（不含子部门，DOC-04 §3.2） */
  deptId?: number;
}

/** DOC-04 §3.2 POST /api/users 请求体：口令 bcrypt 存储，用户名重复返回 A0420 */
export interface UserCreateReq {
  username: string;
  /** 明文初始口令，仅出现在创建请求中 */
  password: string;
  nickname: string;
  email: string;
  phone: string;
  status: EnableStatus;
  /** 归属部门 id，0 表示未分配 */
  deptId: number;
  /** 角色 id 全量集合 */
  roleIds: number[];
}

/**
 * DOC-04 §3.2 PUT /api/users/{id} 请求体：同 UserCreateReq 但去掉 password。
 * 口令修改只有两条路径：#8 管理员重置、PUT /api/auth/password 本人修改。
 */
export type UserUpdateReq = Omit<UserCreateReq, 'password'>;

/** DOC-04 §3.2 PUT /api/users/{id}/status 请求体 */
export interface UserStatusReq {
  status: EnableStatus;
}

/** DOC-04 §3.2 #8 PUT /api/users/{id}/password 请求体（管理员重置，无需旧密码） */
export interface UserResetPasswordReq {
  /** 新明文口令 */
  password: string;
}

/** DOC-04 §3.2 #9 PUT /api/users/{id}/roles 请求体：全量提交角色 id */
export interface UserAssignRolesReq {
  roleIds: number[];
}
