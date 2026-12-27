/**
 * 通用契约类型与跨服务业务错误码
 */

/** 统一响应包形态 */
export interface ApiEnvelope<T = unknown> {
  code: string;
  message: string;
  data: T;
  traceId?: string;
}

/** 分页查询请求入参 */
export interface PageQuery {
  page?: number;
  pageSize?: number;
  [key: string]: unknown;
}

/** 分页查询结果包（兼容 items 与 list 两种字段规范） */
export interface PageResult<T> {
  items: T[];
  list?: T[];
  total: number;
  page: number;
  pageSize: number;
  quotaLimit?: number;
}

/** 时间字段：一律 RFC3339 字符串（UTC 带 Z） */
export type Rfc3339 = string;

/** 通用错误码集合 */
export const ERR = {
  SUCCESS: '00000',
  BAD_REQUEST: 'A0100',
  VALIDATION_FAILED: 'A0101',
  LOGIN_FAILED: 'A0201',
  UNAUTHORIZED: 'A0200',
  TOKEN_INVALID: 'A0210',
  TOKEN_EXPIRED: 'A0212',
  NO_PERMISSION: 'A0300',
  ACCESS_UNAUTHORIZED: 'A0301',
  OLD_PASSWORD_ERROR: 'A0411',
  ACCOUNT_DISABLED: 'A0422',
  NOT_FOUND: 'A0404',
  CONFLICT: 'A0409',
  INTERNAL_ERROR: 'B0001',
} as const;

export type ErrCode = (typeof ERR)[keyof typeof ERR];
