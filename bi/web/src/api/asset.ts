/**
 * 资源管理接口（DOC-04 §3.15 #74~#78）。
 */
import type { PageResult } from '@/types/common';
import type { AssetItem, AssetListReq, AssetUploadResult } from '@/types/asset';
import { request, type RequestOptions } from './http';

/** #74 资源分页列表（keyword 命中名称、kind 精确筛选） */
export const listAssets = (params: AssetListReq = {}, opts?: RequestOptions) =>
  request<PageResult<AssetItem>>({ url: '/assets', method: 'GET', params }, opts);

/** #75 上传资源（multipart/form-data，字段 file；最终类型由后端魔数判定） */
export const uploadAsset = (file: File, opts?: RequestOptions) => {
  const form = new FormData();
  form.append('file', file);
  return request<AssetUploadResult>({ url: '/assets', method: 'POST', data: form }, opts);
};

/** #76 资源重命名 */
export const renameAsset = (id: number, name: string, opts?: RequestOptions) =>
  request<AssetItem>({ url: `/assets/${id}`, method: 'PUT', data: { name } }, opts);

/** #77 删除资源（软删记录并回收磁盘文件） */
export const deleteAsset = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/assets/${id}`, method: 'DELETE' }, opts);
