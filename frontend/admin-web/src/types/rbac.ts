/**
 * RBAC 权限体系与审计模型
 */

export interface PermissionNode {
  id: number;
  parentId: number;
  name: string;
  code: string;
  type: 'catalog' | 'menu' | 'action';
  route: string;
  icon: string;
  sort: number;
  status: number;
  children?: PermissionNode[];
}

/** 用户出参里的角色摘要：`/api/users` 的 roles 是对象数组，不是 code 字符串数组（契约 §5） */
export interface RoleBrief {
  id: number;
  code: string;
  name: string;
}

export interface SysUser {
  id: number;
  username: string;
  nickname: string;
  email: string;
  phone: string;
  status: number;
  roles?: RoleBrief[];
  lastLoginAt?: string | null;
  createdAt: string;
}

export interface CreateUserReq {
  username: string;
  password: string;
  nickname?: string;
  email?: string;
  phone?: string;
  roleIds?: number[];
  status?: number;
}

export interface UpdateUserReq {
  nickname?: string;
  email?: string;
  phone?: string;
  roleIds?: number[];
  status?: number;
}

export interface SysRole {
  id: number;
  name: string;
  code: string;
  description: string;
  status: number;
  createdAt: string;
}

export interface CreateRoleReq {
  name: string;
  code: string;
  description?: string;
  status?: number;
}

export interface UpdateRoleReq {
  name?: string;
  description?: string;
  status?: number;
}

export interface AuditLog {
  id: number;
  userId: number;
  username: string;
  action: string;
  resource: string;
  ip: string;
  userAgent?: string;
  status: number;
  durationMs: number;
  detail?: string;
  createdAt: string;
}
