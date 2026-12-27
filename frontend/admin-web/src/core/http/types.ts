/**
 * 网络请求相关类型与统一错误对象
 */
import type { AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import { ERR, type ApiEnvelope } from '@/types/common';

export interface RequestOptions {
  /** 静默模式：不弹出全局 Toast 错误提示，由调用方自行捕获处理 */
  silent?: boolean;
}

export const NETWORK_ERROR = 'NETWORK';

export type FlaggedConfig = AxiosRequestConfig & {
  _silent?: boolean;
  _retried?: boolean;
};

export type InternalFlaggedConfig = InternalAxiosRequestConfig & {
  _silent?: boolean;
  _retried?: boolean;
};

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly traceId?: string;
  readonly data?: unknown;

  constructor(code: string, message: string, status: number, traceId?: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.traceId = traceId;
    this.data = data;
  }
}

export { ERR, type ApiEnvelope };
