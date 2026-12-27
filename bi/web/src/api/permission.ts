/**
 * 权限接口（DOC-04 §3.1 #17~#20、§3.4）。权限编码为 system:permission:*。
 * 注意：授权树与菜单渲染都消费同一棵 PermissionNode 树，前端不要自建权限结构。
 */
import type {
  PermissionCreateReq,
  PermissionNode,
  PermissionTreeResp,
  PermissionUpdateReq,
} from '@/types/rbac';
import { request, type RequestOptions } from './http';

/** #17 权限树（system:permission:list），含 action 节点，供授权树勾选与权限维护页 */
export const getPermissionTree = (opts?: RequestOptions) =>
  request<PermissionTreeResp>({ url: '/permissions/tree', method: 'GET' }, opts);

/**
 * #18 新增权限节点（system:permission:create）。
 * code 重复返回 A0440；存在父节点约束时按后端校验提示。
 */
export const createPermission = (payload: PermissionCreateReq, opts?: RequestOptions) =>
  request<PermissionNode>({ url: '/permissions', method: 'POST', data: payload }, opts);

/** #19 修改权限节点（system:permission:update），请求体与新增一致 */
export const updatePermission = (
  id: number,
  payload: PermissionUpdateReq,
  opts?: RequestOptions,
) => request<PermissionNode>({ url: `/permissions/${id}`, method: 'PUT', data: payload }, opts);

/** #20 删除权限节点（system:permission:delete）。存在子节点时返回 A0430 */
export const deletePermission = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/permissions/${id}`, method: 'DELETE' }, opts);
