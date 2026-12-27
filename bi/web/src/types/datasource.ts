/**
 * 数据源契约类型 —— 逐字段对齐 DOC-04 §3.1 #21~#30 与 §3.5。
 * 所有读接口的 password 恒为掩码 `******`（FR-DS-02）；写接口按类型使用不同的表单联合。
 */
import type { EnableStatus, PageQuery, Rfc3339 } from './common';

/**
 * DOC-04 §3.5 支持的数据源类型。
 * 前三种走 host/port 连接串，sqlite 走文件路径。
 * `script` 为系统内置脚本引擎数据源（种子写入，不可在数据源管理中创建/编辑），仅用于脚本数据集取数。
 */
export type DatasourceType = 'mysql' | 'postgres' | 'sqlserver' | 'sqlite' | 'http' | 'script';

/** 掩码常量：读取响应中的 password 恒为此值；更新时传它或空串表示「不修改已存口令」 */
export const PASSWORD_MASK = '******';

/** 五种类型共用的基础字段：名称、启停、备注 */
interface DatasourceFormBase {
  /** 数据源显示名 */
  name: string;
  /** 1=启用 0=禁用；禁用后取数返回 B0502 */
  status: EnableStatus;
  /** 备注说明 */
  remark: string;
}

/**
 * DOC-04 §3.5 关系型（JDBC 风格）连接表单。
 * mysql / postgres / sqlserver 必填 host、port、username、databaseName。
 */
export interface JdbcDatasourceForm extends DatasourceFormBase {
  type: Extract<DatasourceType, 'mysql' | 'postgres' | 'sqlserver'>;
  /** 主机地址或 IP */
  host: string;
  /** 端口：mysql 3306 / postgres 5432 / sqlserver 1433 */
  port: number;
  /** 连接账号；强烈建议使用只读账号（见根 README 安全须知） */
  username: string;
  /** 明文口令；更新时传空串或 PASSWORD_MASK 表示不修改 */
  password: string;
  /** 数据库名 */
  databaseName: string;
  /** schema 名，可为空串（sqlite/mysql 通常留空） */
  schemaName: string;
  /** 驱动附加参数，形如 `charset=utf8mb4&parseTime=True&loc=Local` */
  extraParams: string;
}

/** DOC-04 §3.5 SQLite 表单：仅需文件路径（相对后端工作目录） */
export interface SqliteDatasourceForm extends DatasourceFormBase {
  type: 'sqlite';
  /** 数据库文件路径，如 data/demo.db */
  filePath: string;
}

/** DOC-04 §3.5 HTTP / Web API 表单：Base URL 与鉴权 Token */
export interface HttpDatasourceForm extends DatasourceFormBase {
  type: 'http';
  /** Base URL 地址，如 https://api.example.com */
  host: string;
  /** API Token / Key（选填） */
  password?: string;
  /** 公共请求头 Headers JSON 串，如 {"Accept": "application/json"} */
  extraParams?: string;
}

/**
 * 数据源表单可辨识联合（Discriminated Union）。
 * 表单组件必须按 type 分支渲染字段，用 switch(form.type) 收窄。
 */
export type DatasourceForm = JdbcDatasourceForm | SqliteDatasourceForm | HttpDatasourceForm;

/** DOC-04 §3.5 POST /api/datasources 请求体 */
export type DatasourceCreateReq = DatasourceForm;

/** DOC-04 §3.5 PUT /api/datasources/{id} 请求体（结构同新建；password 掩码/空串=不修改） */
export type DatasourceUpdateReq = DatasourceForm;

/**
 * DOC-04 §3.5 数据源实体（列表、详情、更新响应共用同一结构，全部脱敏）。
 * 注意：password 永远是 PASSWORD_MASK，前端不得尝试回填明文。
 */
export interface Datasource {
  id: number;
  name: string;
  /** 数据源类型，决定表单应展示的字段 */
  type: DatasourceType;
  host: string;
  /** 端口；sqlite 类型为 0 */
  port: number;
  username: string;
  /** 恒为掩码 `******` */
  password: string;
  databaseName: string;
  schemaName: string;
  /** sqlite 文件路径；其余类型为空串 */
  filePath: string;
  extraParams: string;
  status: EnableStatus;
  remark: string;
  /** 引用该数据源的数据集数量；>0 时删除返回 B0503（data.refCount） */
  datasetCount: number;
  /** 创建人用户 id */
  creatorId: number;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** DOC-04 §3.1 #21 GET /api/datasources 查询参数 */
export interface DatasourceListReq extends PageQuery {
  name?: string;
  type?: DatasourceType;
  status?: EnableStatus;
}

/** DOC-04 §3.1 #22 GET /api/datasources/options 下拉项（id/name/type，供数据集选择器） */
export interface DatasourceOption {
  id: number;
  name: string;
  type: DatasourceType;
}

/**
 * DOC-04 §3.5 POST /api/datasources/test 请求体：同新建，额外可带 id。
 * 带 id 且 password 为掩码时，后端复用库中已存口令（因此表单未保存也能测已存数据源）。
 */
export type DatasourceTestReq = DatasourceForm & {
  /** 已保存数据源的 id，可选 */
  id?: number;
};

/**
 * DOC-04 §3.5 连接测试响应体。
 * 契约保证：测试失败也是 HTTP 200 + success=false（见 §8 联调清单），不要用异常分支处理。
 */
export interface DatasourceTestResult {
  /** 是否连接成功 */
  success: boolean;
  /** 建连耗时（毫秒），用于展示性能反馈 */
  elapsedMs: number;
  /** 服务端版本信息，如 "3.36.0"；失败时为空串 */
  serverInfo: string;
  /** 失败原因（驱动返回的可读消息）；成功时为空串 */
  reason: string;
}

/** DOC-04 §3.5 单张库表信息 */
export interface TableInfo {
  /** 表名，写 SQL 时插入用 */
  name: string;
  /** 所属 schema / 数据库名 */
  schema: string;
  /** 表注释 */
  comment: string;
}

/** DOC-04 §3.5 GET /api/datasources/{id}/tables 响应体 */
export interface DatasourceTablesResp {
  tables: TableInfo[];
}

/** DOC-04 §3.2 #7 PUT /api/datasources/{id}/status 请求体 */
export interface DatasourceStatusReq {
  status: EnableStatus;
}
