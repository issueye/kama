/**
 * 设计模板接口（DOC-04 §3.13 #57~#65）。
 */
import type { PageResult } from '@/types/common';
import type {
  TemplateCreateScreenReq,
  TemplateDetail,
  TemplateFromScreenReq,
  TemplateListItem,
  TemplateListReq,
  TemplateSaveReq,
} from '@/types/template';
import { request, type RequestOptions } from './http';

/** #57 模板分页列表 */
export const listTemplates = (params: TemplateListReq = {}, opts?: RequestOptions) =>
  request<PageResult<TemplateListItem>>({ url: '/templates', method: 'GET', params }, opts);

/** 模板类别下拉 */
export const templateCategories = (opts?: RequestOptions) =>
  request<{ categories: string[] }>({ url: '/templates/categories', method: 'GET' }, opts);

/** #59 模板详情（含组件快照） */
export const getTemplate = (id: number, opts?: RequestOptions) =>
  request<TemplateDetail>({ url: `/templates/${id}`, method: 'GET' }, opts);

/** #58 新建模板 */
export const createTemplate = (payload: TemplateSaveReq, opts?: RequestOptions) =>
  request<TemplateDetail>({ url: '/templates', method: 'POST', data: payload }, opts);

/** #60 修改模板 */
export const updateTemplate = (id: number, payload: TemplateSaveReq, opts?: RequestOptions) =>
  request<TemplateDetail>({ url: `/templates/${id}`, method: 'PUT', data: payload }, opts);

/** #61 删除模板 */
export const deleteTemplate = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/templates/${id}`, method: 'DELETE' }, opts);

/** #62 从大屏另存为模板 */
export const saveTemplateFromScreen = (
  screenId: number,
  payload: TemplateFromScreenReq,
  opts?: RequestOptions,
) => request<TemplateDetail>({ url: `/templates/from-screen/${screenId}`, method: 'POST', data: payload }, opts);

/** #63 用模板新建大屏，返回新大屏 id 与名称 */
export const createScreenFromTemplate = (
  id: number,
  payload: TemplateCreateScreenReq,
  opts?: RequestOptions,
) => request<{ id: number; name: string }>({ url: `/templates/${id}/create-screen`, method: 'POST', data: payload }, opts);

/** #64 上传模板缩略图 */
export const uploadTemplateThumb = (id: number, file: File, opts?: RequestOptions) => {
  const form = new FormData();
  form.append('file', file);
  return request<{ thumb: string }>({ url: `/templates/${id}/thumb`, method: 'POST', data: form }, opts);
};
