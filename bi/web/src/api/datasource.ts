/**
 * 数据源接口（DOC-04 §3.1 #21~#30、§3.5）。权限编码为 bi:datasource:*。
 * 读接口 password 恒为掩码 `******`；写接口按 type 使用不同的表单联合（types/datasource.ts）。
 */
import type { PageResult } from '@/types/common';
import type {
  Datasource,
  DatasourceCreateReq,
  DatasourceListReq,
  DatasourceOption,
  DatasourceStatusReq,
  DatasourceTablesResp,
  DatasourceTestReq,
  DatasourceTestResult,
  DatasourceUpdateReq,
} from '@/types/datasource';
import { request, type RequestOptions } from './http';

/** #21 分页列表（bi:datasource:list），行内 datasetCount>0 时删除会返回 B0503 */
export const listDatasources = (params: DatasourceListReq = {}, opts?: RequestOptions) =>
  request<PageResult<Datasource>>({ url: '/datasources', method: 'GET', params }, opts);

/** #22 下拉选项（bi:datasource:list），只回 id/name/type，供数据集表单 */
export const listDatasourceOptions = (opts?: RequestOptions) =>
  request<DatasourceOption[]>({ url: '/datasources/options', method: 'GET' }, opts);

/** #23 详情（bi:datasource:list），口令脱敏 */
export const getDatasource = (id: number, opts?: RequestOptions) =>
  request<Datasource>({ url: `/datasources/${id}`, method: 'GET' }, opts);

/** #24 新增（bi:datasource:create） */
export const createDatasource = (payload: DatasourceCreateReq, opts?: RequestOptions) =>
  request<Datasource>({ url: '/datasources', method: 'POST', data: payload }, opts);

/** #25 修改（bi:datasource:update）。password 传空串或掩码表示保留库中原口令 */
export const updateDatasource = (id: number, payload: DatasourceUpdateReq, opts?: RequestOptions) =>
  request<Datasource>({ url: `/datasources/${id}`, method: 'PUT', data: payload }, opts);

/** #26 删除（bi:datasource:delete）。被数据集引用返回 409 + B0503 + data.refCount */
export const deleteDatasource = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/datasources/${id}`, method: 'DELETE' }, opts);

/** #27 启用/禁用（bi:datasource:status）。禁用后取数返回 B0502 */
export const updateDatasourceStatus = (
  id: number,
  payload: DatasourceStatusReq,
  opts?: RequestOptions,
) => request<null>({ url: `/datasources/${id}/status`, method: 'PUT', data: payload }, opts);

/**
 * #28 表单未保存时测试连接（bi:datasource:test）。
 * 契约保证失败也是 HTTP 200 + success=false，因此不要用 catch 判断连通性。
 */
export const testDatasource = (payload: DatasourceTestReq, opts?: RequestOptions) =>
  request<DatasourceTestResult>({ url: '/datasources/test', method: 'POST', data: payload }, opts);

/** #29 测试已存在的数据源（bi:datasource:test） */
export const testExistingDatasource = (id: number, opts?: RequestOptions) =>
  request<DatasourceTestResult>({ url: `/datasources/${id}/test`, method: 'POST' }, opts);

/** #30 库表列表（bi:datasource:table），供数据集 SQL 编写辅助 */
export const listDatasourceTables = (id: number, opts?: RequestOptions) =>
  request<DatasourceTablesResp>({ url: `/datasources/${id}/tables`, method: 'GET' }, opts);
