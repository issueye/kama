/**
 * 通用契约类型 —— 逐字段对齐 DOC-04 §1「通用约定」。
 * 本文件与 src/types/* 一起构成前端冻结类型面：其他开发者只消费、不修改。
 * 字段命名一律 lowerCamelCase（DOC-04 §1 传输格式）。
 */

/** DOC-04 §1.2 统一响应包：所有接口（含错误）HTTP 响应体恒为此结构 */
export interface ApiEnvelope<T> {
  /** 5 位业务码，`"00000"` 表示成功；其余一律视为业务失败 */
  code: string;
  /** 可直接展示给用户的中文消息，不含堆栈与 SQL */
  message: string;
  /** 业务数据；失败时为 null */
  data: T;
  /** 与响应头 X-Request-Id 一致，排障用 */
  traceId?: string;
}

/** DOC-04 §1.1 分页响应体（位于 envelope.data） */
export interface PageResult<T> {
  /** 当前页数据；无数据时为空数组而不是 null */
  list: T[];
  /** 满足筛选条件的总条数，用于分页器 */
  total: number;
  /** 回显的当前页码，从 1 开始 */
  page: number;
  /** 回显的每页条数，后端上限 200 */
  pageSize: number;
  /**
   * 仅在**列表确实被授权上限裁剪过**时出现（DOC-04 §1.1）：值是本次生效的授权上限 N。
   * 未被裁剪时字段缺失，因此判断只能用 `quotaLimit != null`，不能当成"0 或不存在"来用。
   */
  quotaLimit?: number;
}

/** DOC-04 §1.1 分页请求参数（作为 Query 传递，全部可省略走后端默认值） */
export interface PageQuery {
  /** 页码，默认 1，最小 1 */
  page?: number;
  /** 每页条数，默认 20，最大 200 */
  pageSize?: number;
  /** 排序，形如 `createdAt:desc` */
  sort?: string;
}

/**
 * DOC-04 §1 状态字段约定：接口与请求体中的 status 统一为 1/0。
 * 注意与大屏状态 ScreenStatus（draft/published/offline，DOC-04 §3.7）区分，后者是另一套字面量。
 */
export type EnableStatus = 0 | 1;

/** 时间字段：一律 RFC3339 字符串（UTC 带 Z），前端按本地时区展示（DOC-04 §1 时间） */
export type Rfc3339 = string;

/** 业务码常量（DOC-04 §1.3 错误码字典）。分支判断只允许引用这里，禁止散落字符串字面量。 */
export const ERR = {
  /** 200 成功 */
  SUCCESS: '00000',

  /** 400 请求参数错误（校验失败）；表单类接口需回填 data.fieldErrors */
  PARAM_ERROR: 'A0100',
  /** 400 令牌无效或已过期 → 清登录态跳登录 */
  TOKEN_INVALID: 'A0211',
  /** 400 访问令牌已过期 → 静默刷新令牌并重放请求 */
  TOKEN_EXPIRED: 'A0212',
  /** 401 未登录或缺少令牌 → 清登录态跳登录 */
  UNAUTHORIZED: 'A0200',
  /** 401 账号或密码错误 → 登录页提示 */
  LOGIN_FAILED: 'A0210',
  /** 401 账号已被禁用 → 登录页提示 */
  ACCOUNT_DISABLED: 'A0213',
  /** 403 访问未授权 → 跳 403 页 */
  ACCESS_UNAUTHORIZED: 'A0300',
  /** 403 没有该操作权限 → toast + 按钮置灰 */
  NO_PERMISSION: 'A0301',
  /** 404 资源不存在 → 跳 404 / toast */
  NOT_FOUND: 'A0400',
  /** 409 用户名已存在 → 表单提示 */
  USERNAME_EXISTS: 'A0420',
  /** 409 不允许删除该用户（超管或本人）→ toast */
  USER_DELETE_FORBIDDEN: 'A0421',
  /** 400 原密码错误 → 表单提示 */
  OLD_PASSWORD_ERROR: 'A0411',
  /** 409 存在子权限节点，无法删除 → toast */
  PERMISSION_HAS_CHILDREN: 'A0430',
  /** 409 角色已分配用户，无法删除 → toast */
  ROLE_IN_USE: 'A0431',
  /** 409 权限编码已存在 → 表单提示 */
  PERMISSION_CODE_EXISTS: 'A0440',

  /** 500 系统内部错误 → toast + 展示 traceId */
  INTERNAL_ERROR: 'B0100',

  /** 400 数据源连接失败 → 展示驱动返回的可读原因 */
  DS_CONNECT_FAILED: 'B0500',
  /** 404 数据源不存在 */
  DS_NOT_FOUND: 'B0501',
  /** 400 数据源已禁用 */
  DS_DISABLED: 'B0502',
  /** 409 数据源被数据集引用，无法删除（data.refCount） */
  DS_REFERENCED: 'B0503',

  /** 400 SQL 语句为空 */
  SQL_EMPTY: 'B0510',
  /** 400 SQL 不被允许（非只读 / 多语句）→ 展示违规关键字 */
  SQL_NOT_ALLOWED: 'B0511',
  /** 400 缺少必填查询参数（data.missing[]） */
  QUERY_PARAM_MISSING: 'B0512',
  /** 504 查询执行超时 */
  QUERY_TIMEOUT: 'B0513',
  /** 500 查询执行失败（SQL 语法 / 列不存在等） */
  QUERY_FAILED: 'B0514',

  /** 404 大屏不存在 */
  SCREEN_NOT_FOUND: 'B0520',
  /** 403 大屏未发布或已下线 → 投放页专用提示 */
  SCREEN_NOT_PUBLISHED: 'B0521',
  /** 403 投放令牌缺失或不匹配 → 投放页展示「链接无效或已下线」，不跳登录 */
  PUBLISH_TOKEN_INVALID: 'B0541',
  /** 403 投放取数请求的数据集未被该大屏引用 → 仅该项降级为错误占位 */
  PUBLISH_DATASET_FORBIDDEN: 'B0542',
} as const;

export type BizCode = (typeof ERR)[keyof typeof ERR];

/** B0503 / 数据集删除被引用时的附加数据 */
export interface RefCountData {
  refCount: number;
}

/** B0512 的附加数据：缺失的必填参数名 */
export interface MissingParamsData {
  missing: string[];
}

/** A0100 的附加数据：字段级校验错误，key 为表单字段名 */
export interface FieldErrorsData {
  fieldErrors?: Record<string, string>;
}
