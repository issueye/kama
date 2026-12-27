/**
 * 数据集与取数契约类型 —— 逐字段对齐 DOC-04 §3.6（数据集）、§4（取数契约）。
 * QueryResult 是全平台唯一的查询结果结构（§4.2），组件适配器与表格都消费它。
 */
import type { EnableStatus, PageQuery, Rfc3339 } from './common';
import type { DatasourceType } from './datasource';

/** SQL 结果值的归一化类型（DOC-04 §4.2 columns 规则） */
export type ColumnDataType = 'STRING' | 'NUMBER' | 'BOOL' | 'TIME' | 'BYTES' | 'ARRAY' | 'OBJECT';

/**
 * 单元格值。规则（DOC-04 §4.2）：
 * - NULL 序列化为 null，且键不省略；
 * - 数值为 JSON number，超出安全整数范围时降级为字符串（按列 dataType 转换）；
 * - 时间为 RFC3339 字符串；
 * - 脚本数据集可返回嵌套结构：嵌套对象被后端扁平化为点路径叶列（jsonPath 绑定），
 *   数组等剩余复合值（dataType=ARRAY / OBJECT）以 JSON 形态原样下发。
 */
export type CellValue = string | number | boolean | null | CellValue[] | { [key: string]: CellValue };

/**
 * DOC-04 §3.6 数据集参数。
 * SQL 中以 `:name` 占位（如 `WHERE year = :year`），执行时按声明绑定为数据库占位符，禁止字符串拼接（FR-DAT-03）。
 */
export interface DatasetParam {
  /** 参数名，须与 SQL 中 `:name` 一致 */
  name: string;
  /** 表单展示名 */
  label: string;
  /** 默认值；必填参数缺失时后端返回 B0512 */
  defaultValue: string;
  /** 是否必填 */
  required: boolean;
}

/**
 * 数据集字段（列）定义。
 * dataType 为数据库驱动的原始类型名（如 TEXT / REAL / INTEGER，DOC-04 §3.6 示例），
 * 与 QueryResult.columns[].dataType 的归一化类型（ColumnDataType）不是同一套值域，不要混用。
 */
export interface DatasetField {
  name: string;
  /** 驱动返回的原始类型名 */
  dataType: string;
}

/**
 * DOC-04 §3.6 数据集实体（列表项与详情共用）。
 * fields 由 POST /api/datasets/analyze 推断后随保存落库，是设计器字段映射的列来源。
 */
export interface Dataset {
  id: number;
  /** 数据集名称，后端唯一 */
  name: string;
  /** 所属数据源 id */
  datasourceId: number;
  /** 冗余的数据源名，便于列表展示 */
  datasourceName: string;
  /** 冗余的数据源类型 */
  datasourceType: DatasourceType;
  /** 只读 SQL；后端安全网关仅允许单条 SELECT / WITH（FR-DAT-02，违规返回 B0511） */
  sqlText: string;
  /** 参数声明列表 */
  params: DatasetParam[];
  /** 字段（列）定义 */
  fields: DatasetField[];
  status: EnableStatus;
  /** 备注 */
  remark: string;
  /** 创建人用户 id */
  creatorId: number;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** DOC-04 §3.6 POST /api/datasets 与 PUT /api/datasets/{id} 请求体 */
export interface DatasetSaveReq {
  name: string;
  datasourceId: number;
  remark: string;
  sqlText: string;
  params: DatasetParam[];
  status: EnableStatus;
}

/** DOC-04 §3.1 #31 GET /api/datasets 查询参数 */
export interface DatasetListReq extends PageQuery {
  name?: string;
  datasourceId?: number;
  status?: EnableStatus;
}

/**
 * DOC-04 §3.1 #32 GET /api/datasets/options 下拉项：设计器组件绑定专用，含 fields。
 * 之所以把 fields 一起下发，是为了让组件配置面板无需再逐个请求数据集详情。
 */
export interface DatasetOption {
  id: number;
  name: string;
  datasourceId: number;
  /** 该数据集可用字段，供字段映射下拉直接使用 */
  fields: DatasetField[];
}

/** DOC-04 §3.1 #32 GET /api/datasets/options 查询参数 */
export interface DatasetOptionQuery {
  /** 按数据源过滤可选数据集 */
  datasourceId?: number;
}

/** DOC-04 §3.6 POST /api/datasets/analyze 请求体：SQL 字段推断（FR-DAT-04） */
export interface DatasetAnalyzeReq {
  datasourceId: number;
  sqlText: string;
  /** 推断时使用的参数值，无值传空对象 */
  params: Record<string, string>;
}

/** DOC-04 §3.6 POST /api/datasets/analyze 响应体 */
export interface DatasetAnalyzeResp {
  fields: DatasetField[];
}

/* ============================== 取数 ============================== */

/**
 * DOC-04 §4.2 查询列定义。
 * name 与 SQL 选择列对应（重复列名后端已用 `c_2` 形式去重并同步到这里）；
 * label 为展示名；dataType 为归一化类型。
 */
export interface QueryColumn {
  name: string;
  label: string;
  dataType: ColumnDataType;
}

/** 数据行：键为列名，值允许 null（NULL 不省略键）。 */
export type QueryRow = Record<string, CellValue>;

/**
 * DOC-04 §4.2 QueryResult —— 平台唯一结果结构。
 * 单查（#39）、预览（#38）、批量（#40 的每个子结果）都返回它。
 */
export interface QueryResult {
  /** 本次查询所属数据集 id */
  datasetId: number;
  /** 列定义，顺序与 SQL 选择列一致 */
  columns: QueryColumn[];
  /** 行数据，对象数组，键为列名 */
  rows: QueryRow[];
  /** 返回行数（受 limit 截断后的实际行数） */
  total: number;
  /** 命中行数上限时为 true，需要在界面提示数据不完整 */
  truncated: boolean;
  /** 服务端执行耗时（毫秒） */
  elapsedMs: number;
  /** 本次结果的生成时间；命中缓存时为缓存写入时间 */
  refreshedAt: Rfc3339;
  /** 是否命中结果缓存（FR-DAT-07，默认 TTL 关闭时恒为 false） */
  fromCache: boolean;
}

/**
 * DOC-04 §4.1 组件取数请求体。
 * params 的键必须覆盖数据集所有 required 参数，否则返回 B0512。
 */
export interface DatasetQueryReq {
  /** 参数名 → 参数值 */
  params?: Record<string, string>;
  /** 行数上限；预览默认 50，组件取数默认 500，最大 1000（FR-DAT-05） */
  limit?: number;
  /** 排序列名，必须是 columns 中存在的列 */
  orderBy?: string;
  /** 排序方向 */
  orderDir?: 'asc' | 'desc';
}

/** DOC-04 §3.6 POST /api/datasets/{id}/preview 请求体 */
export interface DatasetPreviewReq {
  params: Record<string, string>;
  /** 预览行数，默认 50 */
  limit?: number;
}

/**
 * DOC-04 §4.3 批量取数子查询。
 * key 由前端生成（通常用组件 tempId），用于把结果回填到对应组件。
 */
export interface BatchQueryItem extends DatasetQueryReq {
  key: string;
  datasetId: number;
}

/** DOC-04 §4.3 POST /api/datasets/query/batch 请求体 */
export interface BatchQueryReq {
  queries: BatchQueryItem[];
}

/**
 * DOC-04 §3.19 #100 POST /api/publish/screens/{codeOrId}/query/batch 请求体：
 * #40 BatchQueryReq 全字段 + 顶层投放令牌（与 queries 平级）。
 */
export interface PublishBatchQueryReq extends BatchQueryReq {
  /** 投放令牌（48 位小写十六进制） */
  token: string;
}

/**
 * DOC-04 §4.3 子查询失败标记：results[key] 要么是 QueryResult，要么是 { error }。
 * 契约保证单个子查询失败不影响其他 key，前端按组件粒度降级为错误占位。
 */
export interface BatchQueryError {
  /** 与 §1.3 同字典的业务码，如 B0514 */
  code: string;
  /** 可直接展示的原因 */
  message: string;
}

/** results 的值类型：成功结果或错误标记，用 isBatchError 收窄 */
export type BatchQueryResult = QueryResult | { error: BatchQueryError };

/** DOC-04 §4.3 POST /api/datasets/query/batch 响应体 */
export interface BatchQueryResp {
  /** key → 子查询结果；请求中的每个 key 都会出现在这里 */
  results: Record<string, BatchQueryResult>;
}

/** 类型守卫：判定批量结果中的某一项是否为子查询错误 */
export function isBatchError(result: BatchQueryResult): result is { error: BatchQueryError } {
  return typeof result === 'object' && result !== null && 'error' in result;
}
