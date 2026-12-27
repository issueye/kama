/**
 * 组合组件接口（DOC-04 §3.14 #66~#73）。
 */
import type { PageResult } from '@/types/common';
import type { CompositeDetail, CompositeListItem, CompositeListReq, CompositeSaveReq } from '@/types/composite';
import { request, type RequestOptions } from './http';

/** #66 组合分页列表 */
export const listComposites = (params: CompositeListReq = {}, opts?: RequestOptions) =>
  request<PageResult<CompositeListItem>>({ url: '/composites', method: 'GET', params }, opts);

/** 组合类别下拉 */
export const compositeCategories = (opts?: RequestOptions) =>
  request<{ categories: string[] }>({ url: '/composites/categories', method: 'GET' }, opts);

/** #68 组合详情（含相对坐标组件） */
export const getComposite = (id: number, opts?: RequestOptions) =>
  request<CompositeDetail>({ url: `/composites/${id}`, method: 'GET' }, opts);

/** #67 新建组合 */
export const createComposite = (payload: CompositeSaveReq, opts?: RequestOptions) =>
  request<CompositeDetail>({ url: '/composites', method: 'POST', data: payload }, opts);

/** #69 修改组合 */
export const updateComposite = (id: number, payload: CompositeSaveReq, opts?: RequestOptions) =>
  request<CompositeDetail>({ url: `/composites/${id}`, method: 'PUT', data: payload }, opts);

/** #70 删除组合 */
export const deleteComposite = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/composites/${id}`, method: 'DELETE' }, opts);

/** #71 从组件数组另存为组合（设计器多选另存） */
export const saveCompositeFromWidgets = (payload: CompositeSaveReq, opts?: RequestOptions) =>
  request<CompositeDetail>({ url: '/composites/from-widgets', method: 'POST', data: payload }, opts);

/** #72 上传组合缩略图 */
export const uploadCompositeThumb = (id: number, file: File, opts?: RequestOptions) => {
  const form = new FormData();
  form.append('file', file);
  return request<{ thumb: string }>({ url: `/composites/${id}/thumb`, method: 'POST', data: form }, opts);
};
