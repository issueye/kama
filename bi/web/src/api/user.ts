/**
 * 用户接口（DOC-04 §3.1 #2~#9、§3.2）。权限编码全部为 system:user:*。
 * 契约保证：任何响应都不含 password 字段（包括掩码形态）。
 */
import type { PageResult } from '@/types/common';
import type {
  User,
  UserAssignRolesReq,
  UserCreateReq,
  UserListReq,
  UserResetPasswordReq,
  UserStatusReq,
  UserUpdateReq,
} from '@/types/rbac';
import { request, type RequestOptions } from './http';

/** #2 分页列表：username/nickname 模糊、status 精确、roleId 反查（system:user:list） */
export const listUsers = (params: UserListReq = {}, opts?: RequestOptions) =>
  request<PageResult<User>>({ url: '/users', method: 'GET', params }, opts);

/** #3 新增用户（system:user:create）。用户名重复返回 A0420 */
export const createUser = (payload: UserCreateReq, opts?: RequestOptions) =>
  request<User>({ url: '/users', method: 'POST', data: payload }, opts);

/** #4 用户详情（system:user:list），结构与列表项一致 */
export const getUser = (id: number, opts?: RequestOptions) =>
  request<User>({ url: `/users/${id}`, method: 'GET' }, opts);

/** #5 修改用户资料（system:user:update）。不含 password，口令走 resetUserPassword */
export const updateUser = (id: number, payload: UserUpdateReq, opts?: RequestOptions) =>
  request<User>({ url: `/users/${id}`, method: 'PUT', data: payload }, opts);

/** #6 删除用户（system:user:delete，软删除）。超管与本人返回 A0421 */
export const deleteUser = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/users/${id}`, method: 'DELETE' }, opts);

/** #7 启用/禁用（system:user:status）。禁用后该用户下次请求即 401 */
export const updateUserStatus = (id: number, payload: UserStatusReq, opts?: RequestOptions) =>
  request<null>({ url: `/users/${id}/status`, method: 'PUT', data: payload }, opts);

/** #8 管理员重置密码（system:user:resetPwd），无需旧密码 */
export const resetUserPassword = (id: number, payload: UserResetPasswordReq, opts?: RequestOptions) =>
  request<null>({ url: `/users/${id}/password`, method: 'PUT', data: payload }, opts);

/** #9 分配角色（system:user:assignRole）。roleIds 为全量集合，未列出的即撤销 */
export const assignUserRoles = (id: number, payload: UserAssignRolesReq, opts?: RequestOptions) =>
  request<null>({ url: `/users/${id}/roles`, method: 'PUT', data: payload }, opts);
