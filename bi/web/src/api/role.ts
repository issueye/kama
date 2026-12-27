/**
 * 角色接口（DOC-04 §3.1 #10~#16、§3.3）。权限编码为 system:role:*。
 * 内置角色（builtin=true）code 不可修改、不可删除，但权限集合可调整。
 */
import type { PageResult } from '@/types/common';
import type {
  Role,
  RoleGrantReq,
  RoleListReq,
  RoleOption,
  RolePermissionsResp,
  RoleSaveReq,
} from '@/types/rbac';
import { request, type RequestOptions } from './http';

/** #10 分页列表（system:role:list），含 userCount 用于删除前提示 */
export const listRoles = (params: RoleListReq = {}, opts?: RequestOptions) =>
  request<PageResult<Role>>({ url: '/roles', method: 'GET', params }, opts);

/**
 * #11 角色下拉选项（system:role:list）。
 * 契约注明「仅需登录」，因此用户表单里的角色选择器可以在没有 role 管理权限时使用。
 */
export const listRoleOptions = (opts?: RequestOptions) =>
  request<RoleOption[]>({ url: '/roles/options', method: 'GET' }, opts);

/** #12 新增角色（system:role:create）。可选 permissionIds 一次完成授权（等同 #16） */
export const createRole = (payload: RoleSaveReq, opts?: RequestOptions) =>
  request<Role>({ url: '/roles', method: 'POST', data: payload }, opts);

/** #13 修改角色（system:role:update） */
export const updateRole = (id: number, payload: RoleSaveReq, opts?: RequestOptions) =>
  request<Role>({ url: `/roles/${id}`, method: 'PUT', data: payload }, opts);

/** #14 删除角色（system:role:delete）。已分配用户返回 A0431，内置角色不允许删除 */
export const deleteRole = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/roles/${id}`, method: 'DELETE' }, opts);

/** #15 读取角色已授权的权限节点 id（system:role:list），用于授权树回填勾选 */
export const getRolePermissions = (id: number, opts?: RequestOptions) =>
  request<RolePermissionsResp>({ url: `/roles/${id}/permissions`, method: 'GET' }, opts);

/** #16 全量提交授权（system:role:grant）。提交后立即生效，用户下次请求即体现新权限 */
export const grantRolePermissions = (id: number, payload: RoleGrantReq, opts?: RequestOptions) =>
  request<null>({ url: `/roles/${id}/permissions`, method: 'PUT', data: payload }, opts);
