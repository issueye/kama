/**
 * 字典接口（DOC-04 §3.1 #90~#98、§3.17）。权限编码为 system:dict:*（data/options 仅需登录）。
 */
import type {
  DictData,
  DictDataCreateReq,
  DictDataListResp,
  DictDataOptionsResp,
  DictDataUpdateReq,
  DictType,
  DictTypeCreateReq,
  DictTypeListReq,
  DictTypeUpdateReq,
} from '@/types/dict';
import type { PageResult } from '@/types/common';
import { request, type RequestOptions } from './http';

/** #90 字典类型分页列表（system:dict:list） */
export const listDictTypes = (params: DictTypeListReq = {}, opts?: RequestOptions) =>
  request<PageResult<DictType>>({ url: '/dicts/types', method: 'GET', params }, opts);

/** #91 新增字典类型（system:dict:create）。code 重复返回 B0532 */
export const createDictType = (payload: DictTypeCreateReq, opts?: RequestOptions) =>
  request<DictType>({ url: '/dicts/types', method: 'POST', data: payload }, opts);

/** #92 修改字典类型（system:dict:update）。请求体不含 code */
export const updateDictType = (id: number, payload: DictTypeUpdateReq, opts?: RequestOptions) =>
  request<DictType>({ url: `/dicts/types/${id}`, method: 'PUT', data: payload }, opts);

/** #93 删除字典类型（system:dict:delete），级联软删其全部数据项 */
export const deleteDictType = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/dicts/types/${id}`, method: 'DELETE' }, opts);

/** #94 某类型的全部数据项（system:dict:list，含禁用，sort 升序）。类型不存在返回 B0526 */
export const listDictData = (dictType: string, opts?: RequestOptions) =>
  request<DictDataListResp>(
    { url: '/dicts/data', method: 'GET', params: { type: dictType } },
    opts,
  );

/** #95 新增数据项（system:dict:create）。类型内 value 重复返回 B0533 */
export const createDictData = (payload: DictDataCreateReq, opts?: RequestOptions) =>
  request<DictData>({ url: '/dicts/data', method: 'POST', data: payload }, opts);

/** #96 修改数据项（system:dict:update）。请求体不含 dictType */
export const updateDictData = (id: number, payload: DictDataUpdateReq, opts?: RequestOptions) =>
  request<DictData>({ url: `/dicts/data/${id}`, method: 'PUT', data: payload }, opts);

/** #97 删除数据项（system:dict:delete，软删） */
export const deleteDictData = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/dicts/data/${id}`, method: 'DELETE' }, opts);

/** #98 业务下拉取数（登录即可）：仅启用项 label/value，类型不存在返回空数组 */
export const listDictDataOptions = (dictType: string, opts?: RequestOptions) =>
  request<DictDataOptionsResp>(
    { url: '/dicts/data/options', method: 'GET', params: { type: dictType } },
    opts,
  );
