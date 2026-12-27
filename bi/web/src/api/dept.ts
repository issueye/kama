/**
 * 部门接口（DOC-04 §3.1 #85~#89、§3.18）。权限编码为 system:dept:*（options 仅需登录）。
 */
import type { DeptNode, DeptOptionsResp, DeptSaveReq } from '@/types/dept';
import { request, type RequestOptions } from './http';

/** #85 部门树（system:dept:list），含禁用节点，供管理页与上级部门选择 */
export const getDeptTree = (opts?: RequestOptions) =>
  request<DeptNode[]>({ url: '/depts/tree', method: 'GET' }, opts);

/** #89 部门下拉（登录即可），仅启用节点，pathName 为全路径名 */
export const getDeptOptions = (opts?: RequestOptions) =>
  request<DeptOptionsResp>({ url: '/depts/options', method: 'GET' }, opts);

/** #86 新增部门（system:dept:create）。同级重名返回 A0100；父部门不存在返回 B0528 */
export const createDept = (payload: DeptSaveReq, opts?: RequestOptions) =>
  request<DeptNode>({ url: '/depts', method: 'POST', data: payload }, opts);

/** #87 修改部门（system:dept:update）。parentId 指向自身或后代返回 B0531 */
export const updateDept = (id: number, payload: DeptSaveReq, opts?: RequestOptions) =>
  request<DeptNode>({ url: `/depts/${id}`, method: 'PUT', data: payload }, opts);

/** #88 删除部门（system:dept:delete，软删）。有子部门 B0529 / 有用户 B0530 */
export const deleteDept = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/depts/${id}`, method: 'DELETE' }, opts);
