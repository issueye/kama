/**
 * 数据集接口（DOC-04 §3.1 #31~#40、§3.6、§4）。权限编码为 bi:dataset:*。
 * QueryResult 是全平台唯一结果结构；批量取数按组件粒度降级，不在拦截器弹红条。
 */
import type { PageResult } from '@/types/common';
import type {
  BatchQueryReq,
  BatchQueryResp,
  Dataset,
  DatasetAnalyzeReq,
  DatasetAnalyzeResp,
  DatasetListReq,
  DatasetOption,
  DatasetOptionQuery,
  DatasetPreviewReq,
  PublishBatchQueryReq,
  QueryResult,
  DatasetQueryReq,
  DatasetSaveReq,
} from '@/types/dataset';
import { request, type RequestOptions } from './http';

/** #31 分页列表（bi:dataset:list） */
export const listDatasets = (params: DatasetListReq = {}, opts?: RequestOptions) =>
  request<PageResult<Dataset>>({ url: '/datasets', method: 'GET', params }, opts);

/**
 * #32 组件绑定用下拉（bi:dataset:list），含 fields（DOC-04 §3.1 #32）。
 * 传 datasourceId 可按数据源过滤；一次拉全量缓存到设计器 store，避免每个组件重复请求。
 * 结果集较大，调用方通常传 { silent: true } 自行处理失败。
 */
export const listDatasetOptions = (params: DatasetOptionQuery = {}, opts?: RequestOptions) =>
  request<DatasetOption[]>({ url: '/datasets/options', method: 'GET', params }, opts);

/** #33 详情（bi:dataset:list），含 sqlText / params / fields */
export const getDataset = (id: number, opts?: RequestOptions) =>
  request<Dataset>({ url: `/datasets/${id}`, method: 'GET' }, opts);

/** #34 新增（bi:dataset:create）。SQL 非只读返回 B0511，为空返回 B0510 */
export const createDataset = (payload: DatasetSaveReq, opts?: RequestOptions) =>
  request<Dataset>({ url: '/datasets', method: 'POST', data: payload }, opts);

/** #35 修改（bi:dataset:update），请求体与新增一致 */
export const updateDataset = (id: number, payload: DatasetSaveReq, opts?: RequestOptions) =>
  request<Dataset>({ url: `/datasets/${id}`, method: 'PUT', data: payload }, opts);

/** #36 删除（bi:dataset:delete）。被组件引用返回 409 + B0503 + data.refCount */
export const deleteDataset = (id: number, opts?: RequestOptions) =>
  request<null>({ url: `/datasets/${id}`, method: 'DELETE' }, opts);

/** #37 SQL 字段推断（bi:dataset:preview），用于编辑页「解析字段」按钮 */
export const analyzeDataset = (payload: DatasetAnalyzeReq, opts?: RequestOptions) =>
  request<DatasetAnalyzeResp>({ url: '/datasets/analyze', method: 'POST', data: payload }, opts);

/** #38 数据预览（bi:dataset:preview），默认 50 行、上限 1000 行（FR-DAT-05） */
export const previewDataset = (id: number, payload: DatasetPreviewReq, opts?: RequestOptions) =>
  request<QueryResult>({ url: `/datasets/${id}/preview`, method: 'POST', data: payload }, opts);

/**
 * #39 组件取数（bi:dataset:query，DOC-04 §4.1）。
 * 缺必填参数返回 B0512（data.missing[]），超时 B0513，执行失败 B0514 —— 均由调用方按组件粒度呈现。
 */
export const queryDataset = (id: number, payload: DatasetQueryReq = {}, opts?: RequestOptions) =>
  request<QueryResult>({ url: `/datasets/${id}/query`, method: 'POST', data: payload }, opts);

/**
 * #40 批量取数（bi:dataset:query，DOC-04 §4.3）。
 * 同一 datasetId + params 只提交一次（去重是调用方职责，见 DOC-04 §6.3）；
 * 单个子查询失败只污染该 key（值为 { error }），所以这里默认静默。
 */
export const batchQueryDatasets = (payload: BatchQueryReq, opts?: RequestOptions) =>
  request<BatchQueryResp>(
    { url: '/datasets/query/batch', method: 'POST', data: payload },
    { silent: true, ...opts },
  );

/**
 * #100 投放页批量取数（免登录，DOC-04 §3.19）：body = #40 全字段 + 顶层 token。
 * 服务端把 datasetId 限制在该大屏引用的数据集白名单内，越界项返回 B0542 的逐项错误，
 * 因此与 #40 一样默认静默，由组件按 key 自行降级。
 */
export const batchQueryPublishDatasets = (
  codeOrId: number | string,
  payload: PublishBatchQueryReq,
  opts?: RequestOptions,
) =>
  request<BatchQueryResp>(
    { url: `/publish/screens/${codeOrId}/query/batch`, method: 'POST', data: payload },
    { silent: true, ...opts },
  );

/** #41 脚本在线调试（bi:dataset:preview，DOC-04 §3.6） */
export interface ScriptTestResult {
  result: QueryResult;
  logs: string[];
  durationMs: number;
}

export const testScriptDataset = (
  payload: { script: string; params?: Record<string, any> },
  opts?: RequestOptions,
) =>
  request<ScriptTestResult>({ url: '/datasets/test-script', method: 'POST', data: payload }, opts);

/** #42 动态数据集执行端点（bi:dataset:query，DOC-04 §3.6） */
export const executeDataset = (
  id: number,
  payload: DatasetQueryReq = {},
  opts?: RequestOptions,
) =>
  request<QueryResult>({ url: `/datasets/${id}/execute`, method: 'POST', data: payload }, opts);

