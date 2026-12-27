/**
 * 系统后台管理接口（用户/角色/权限/审计/设置）
 */
import { request } from '@/core/http';
import type { PageResult } from '@/types/common';
import type {
  AuditLog,
  CreateRoleReq,
  CreateUserReq,
  PermissionNode,
  SysRole,
  SysUser,
  UpdateRoleReq,
  UpdateUserReq,
} from '@/types/rbac';
import type { SysSetting, SysSettingReq } from '@/types/admin';

/* ---------- 用户管理 ---------- */

export interface UserListReq {
  page?: number;
  pageSize?: number;
  keyword?: string;
  status?: number;
  roleId?: number;
}

export function listUsers(params: UserListReq): Promise<PageResult<SysUser>> {
  return request<PageResult<SysUser>>({ url: '/users', method: 'GET', params });
}

export function createUser(payload: CreateUserReq): Promise<SysUser> {
  return request<SysUser>({ url: '/users', method: 'POST', data: payload });
}

export function updateUser(id: number, payload: UpdateUserReq): Promise<SysUser> {
  return request<SysUser>({ url: `/users/${id}`, method: 'PUT', data: payload });
}

export function updateUserStatus(id: number, status: 0 | 1): Promise<null> {
  return request<null>({ url: `/users/${id}/status`, method: 'PUT', data: { status } });
}

export function resetUserPassword(id: number, password: string): Promise<null> {
  return request<null>({ url: `/users/${id}/password`, method: 'PUT', data: { password } });
}

export function assignUserRoles(id: number, roleIds: number[]): Promise<null> {
  return request<null>({ url: `/users/${id}/roles`, method: 'PUT', data: { roleIds } });
}

export function deleteUser(id: number): Promise<null> {
  return request<null>({ url: `/users/${id}`, method: 'DELETE' });
}

/* ---------- 角色与权限 ---------- */

export interface RoleListReq {
  page?: number;
  pageSize?: number;
  keyword?: string;
  status?: number;
}

export interface RoleOption {
  id: number;
  name: string;
  code: string;
}

export interface RolePermissionsResp {
  roleId: number;
  permissionIds: number[];
}

export function listRoles(params: RoleListReq): Promise<PageResult<SysRole>> {
  return request<PageResult<SysRole>>({ url: '/roles', method: 'GET', params });
}

export function listRoleOptions(): Promise<RoleOption[]> {
  return request<RoleOption[]>({ url: '/roles/options', method: 'GET' });
}

export function createRole(payload: CreateRoleReq): Promise<SysRole> {
  return request<SysRole>({ url: '/roles', method: 'POST', data: payload });
}

export function updateRole(id: number, payload: UpdateRoleReq): Promise<SysRole> {
  return request<SysRole>({ url: `/roles/${id}`, method: 'PUT', data: payload });
}

export function deleteRole(id: number): Promise<null> {
  return request<null>({ url: `/roles/${id}`, method: 'DELETE' });
}

export function getRolePermissions(id: number): Promise<RolePermissionsResp> {
  return request<RolePermissionsResp>({ url: `/roles/${id}/permissions`, method: 'GET' });
}

export function grantRolePermissions(id: number, permissionIds: number[]): Promise<null> {
  return request<null>({
    url: `/roles/${id}/permissions`,
    method: 'PUT',
    data: { permissionIds },
  });
}

export function getPermissionTree(): Promise<{ tree: PermissionNode[] }> {
  return request<{ tree: PermissionNode[] }>({ url: '/permissions/tree', method: 'GET' });
}

/* ---------- 审计日志 ---------- */

export interface AuditListReq {
  page?: number;
  pageSize?: number;
  action?: string;
  keyword?: string;
  startTime?: string;
  endTime?: string;
}

export function listAudit(params: AuditListReq): Promise<PageResult<AuditLog>> {
  return request<PageResult<AuditLog>>({ url: '/audit', method: 'GET', params });
}

/* ---------- 系统设置与特性开关 ---------- */

export function getSetting(category?: string): Promise<SysSetting> {
  return request<SysSetting>({ url: '/settings', method: 'GET', params: category ? { category } : undefined });
}

export function updateSetting(data: SysSettingReq): Promise<SysSetting> {
  return request<SysSetting>({ url: '/settings', method: 'PUT', data });
}

export function getFeatures(): Promise<Record<string, boolean>> {
  return request<Record<string, boolean>>({ url: '/features', method: 'GET' });
}
