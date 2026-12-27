/**
 * Axios 统一单例与请求出口
 */
import axios, { type AxiosInstance, type AxiosResponse } from 'axios';
import { ApiError, NETWORK_ERROR, ERR, type ApiEnvelope, type FlaggedConfig, type RequestOptions } from './types';
import { clearTokens } from '@/utils/storage';
import { toast } from 'chestnut';

export const http: AxiosInstance = axios.create({
  baseURL: typeof process !== 'undefined' && process.env?.VITE_API_BASE ? process.env.VITE_API_BASE : '/api',
  timeout: 30000,
  headers: { 'Content-Type': 'application/json;charset=utf-8' },
});

/* ------------------------- 登录态失效回调协作 ------------------------- */

const authClearedListeners = new Set<() => void>();

export function registerAuthClearedListener(fn: () => void): () => void {
  authClearedListeners.add(fn);
  return () => authClearedListeners.delete(fn);
}

export function notifyAuthCleared(): void {
  authClearedListeners.forEach((fn) => fn());
}

export function redirectToLogin(): void {
  if (typeof window === 'undefined') return;
  const { pathname, search } = window.location;
  if (pathname === '/login') return;
  window.location.assign(`/login?redirect=${encodeURIComponent(`${pathname}${search}`)}`);
}

export function clearSession(): void {
  clearTokens();
  notifyAuthCleared();
  redirectToLogin();
}

/* ------------------------- 统一错误呈现 ------------------------- */

export function presentError(error: ApiError, silent: boolean | undefined): void {
  if (silent) return;
  switch (error.code) {
    case ERR.UNAUTHORIZED:
    case ERR.TOKEN_INVALID:
    case ERR.TOKEN_EXPIRED:
      return;
    case ERR.NO_PERMISSION:
    case ERR.ACCESS_UNAUTHORIZED:
      toast.error('没有该操作权限');
      return;
    case ERR.INTERNAL_ERROR:
      toast.error(error.traceId ? `${error.message}（追踪号 ${error.traceId}）` : error.message);
      return;
    case NETWORK_ERROR:
      toast.error('网络异常，请确认服务已启动');
      return;
    default:
      toast.error(error.message || '请求失败');
  }
}

/* ------------------------- 统一解包 ------------------------- */

export function unwrap<T>(response: AxiosResponse<ApiEnvelope<T>>, silent: boolean | undefined): T {
  const env = response.data;
  if (!env || typeof env.code !== 'string') {
    const apiError = new ApiError(NETWORK_ERROR, '响应格式不符合接口契约', response.status);
    presentError(apiError, silent);
    throw apiError;
  }
  if (env.code !== ERR.SUCCESS) {
    const apiError = new ApiError(env.code, env.message, response.status, env.traceId, env.data);
    presentError(apiError, silent);
    throw apiError;
  }
  if (env.data && typeof env.data === 'object') {
    const d = env.data as Record<string, unknown>;
    if (Array.isArray(d.list) && !d.items) {
      d.items = d.list;
    } else if (Array.isArray(d.items) && !d.list) {
      d.list = d.items;
    }
  }
  return env.data;
}

export async function request<T>(config: FlaggedConfig, opts?: RequestOptions): Promise<T> {
  const cfg: FlaggedConfig = { ...config };
  if (opts?.silent) cfg._silent = true;
  const response = await http.request<ApiEnvelope<T>>(cfg);
  return unwrap(response, opts?.silent);
}
