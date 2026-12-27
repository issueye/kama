/**
 * Axios 请求与响应拦截器
 */
import axios, { type AxiosError, type AxiosResponse } from 'axios';
import { http, clearSession, presentError } from './client';
import { refreshQueue } from './refresh_queue';
import {
  ApiError,
  NETWORK_ERROR,
  ERR,
  type ApiEnvelope,
  type InternalFlaggedConfig,
} from './types';
import type { RefreshResp } from '@/types/auth';
import {
  getAccessToken,
  getRefreshToken,
  isAccessTokenExpired,
  setTokens,
} from '@/utils/storage';
import { generateTraceId } from '@/utils/id';

const AUTH_FREE_PATHS = ['/auth/login', '/auth/refresh', '/auth/providers', '/setup/', '/healthz'];

/**
 * 登记宿主的免鉴权路径：命中这些片段的请求不注入令牌、也不会因 401 清登录态。
 * 用于免登录通道（如大屏投放 /publish/screens/*）与其依赖的公开数据接口。
 */
export function addAuthFreePaths(...paths: string[]): void {
  for (const path of paths) {
    const trimmed = path.trim();
    if (trimmed && !AUTH_FREE_PATHS.includes(trimmed)) {
      AUTH_FREE_PATHS.push(trimmed);
    }
  }
}

export const isAuthFree = (url = ''): boolean => {
  const [withoutQuery = ''] = url.split('?');
  const [path = ''] = withoutQuery.split('#');
  if (AUTH_FREE_PATHS.some((p) => path.includes(p))) return true;
  // start/callback/exchange 是一次性票据流程；logout 仍需 Bearer，不能误标为免鉴权。
  return path.includes('/auth/sso/') && !path.endsWith('/logout');
};

/**
 * 静默刷新 AccessToken（单飞 + 挂起队列）
 */
async function refreshAccessToken(): Promise<string | null> {
  if (refreshQueue.refreshing) {
    return refreshQueue.enqueue();
  }

  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  if (refreshQueue.isCoolingDown()) return null;

  refreshQueue.setRefreshing(true);

  try {
    // 裸 axios：防止拦截器递归死锁
    const baseURL = http.defaults.baseURL ?? '/api';
    const res = await axios.post<ApiEnvelope<RefreshResp>>(
      `${baseURL}/auth/refresh`,
      { refreshToken },
      { timeout: 30000, headers: { 'Content-Type': 'application/json;charset=utf-8' } },
    );
    const env = res.data;
    if (env.code !== ERR.SUCCESS || !env.data?.accessToken) {
      refreshQueue.process(new Error(env.message || '刷新失败'), null);
      clearSession();
      return null;
    }

    const newAccessToken = env.data.accessToken;
    const newRefreshToken = env.data.refreshToken ?? refreshToken;
    const expiresIn = env.data.expiresIn ?? 7200;

    setTokens(newAccessToken, newRefreshToken, expiresIn);
    refreshQueue.resetFailure();
    refreshQueue.process(null, newAccessToken);
    return newAccessToken;
  } catch (err) {
    if (axios.isAxiosError(err) && !err.response) {
      refreshQueue.recordFailure();
      refreshQueue.process(err, null);
      return null;
    }
    refreshQueue.process(err, null);
    clearSession();
    return null;
  }
}

/* ------------------------- 请求拦截 ------------------------- */

http.interceptors.request.use(
  async (config) => {
    const cfg = config as InternalFlaggedConfig;

    // 注入链路追踪 Trace-Id
    if (!cfg.headers.has('X-Trace-Id')) {
      cfg.headers.set('X-Trace-Id', generateTraceId());
    }

    // FormData 上传避免覆盖 multipart boundary
    if (typeof FormData !== 'undefined' && cfg.data instanceof FormData) {
      cfg.headers.delete('Content-Type');
      cfg.headers.delete('content-type');
    }

    if (isAuthFree(cfg.url ?? '')) return cfg;
    if (!getAccessToken()) return cfg;

    // 本地预判已过期时先刷新
    if (isAccessTokenExpired() && getRefreshToken()) {
      const token = await refreshAccessToken();
      if (token) {
        cfg.headers.set('Authorization', `Bearer ${token}`);
      }
      return cfg;
    }

    cfg.headers.set('Authorization', `Bearer ${getAccessToken()}`);
    return cfg;
  },
  (error: unknown) => Promise.reject(error),
);

/* ------------------------- 响应拦截 ------------------------- */

function httpFallbackMessage(status: number): string {
  if (status === 404) return '接口不存在';
  if (status >= 500) return '服务暂时不可用';
  return `请求失败（${status}）`;
}

http.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError<ApiEnvelope<unknown>>) => {
    const cfg = error.config as InternalFlaggedConfig | undefined;
    const silent = cfg?._silent;

    if (!error.response) {
      const apiError = new ApiError(NETWORK_ERROR, error.message || '网络异常', 0);
      presentError(apiError, silent);
      return Promise.reject(apiError);
    }

    const { status, data } = error.response;
    const code = data?.code ?? `HTTP_${status}`;
    const build = () =>
      new ApiError(code, data?.message ?? httpFallbackMessage(status), status, data?.traceId, data?.data);

    // 只有认证语义错误才允许刷新/清理会话。业务接口同样可能用 HTTP 401
    // 表达“资源不可用”（如 Agent 未连接），不能因此把用户踢回登录页。
    const authFailure =
      code === ERR.TOKEN_EXPIRED || code === ERR.UNAUTHORIZED || code === ERR.TOKEN_INVALID;

    // 经 /agents/:id/proxy 透传的 Agent 上游响应带 X-Ops-Agent-Proxy: 1。
    // Agent 端的 A0200/A0211 是机器鉴权/上游会话问题，不代表中心用户会话失效；
    // 只返回错误，绝不 refresh/clearSession —— 否则切到 Agent 就会被踢回登录页。
    const viaAgentProxy =
      String(
        (error.response.headers as Record<string, unknown> | undefined)?.[
          'x-ops-agent-proxy'
        ] ?? '',
      ) === '1';
    if (authFailure && viaAgentProxy) {
      const apiError = build();
      presentError(apiError, silent);
      return Promise.reject(apiError);
    }

    if (authFailure && cfg && !cfg._retried && !isAuthFree(cfg.url ?? '')) {
      if (getRefreshToken()) {
        const token = await refreshAccessToken();
        if (token) {
          cfg._retried = true;
          cfg.headers.set('Authorization', `Bearer ${token}`);
          return http.request(cfg);
        }
      }
      clearSession();
      return Promise.reject(build());
    }

    // 认证错误但已重试/免鉴权，或其他业务 401：只返回错误，不清登录态。
    if (authFailure && !isAuthFree(cfg?.url ?? '')) {
      clearSession();
      return Promise.reject(build());
    }

    const apiError = build();
    presentError(apiError, silent);
    return Promise.reject(apiError);
  },
);
