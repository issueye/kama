/**
 * 认证与初始化向导 API
 */
import { request, type RequestOptions } from '@/core/http';
import type {
  AuthProvider,
  AuthProvidersResp,
  ChangePasswordReq,
  DbConfigForm,
  LoginReq,
  LoginResp,
  RunSetupReq,
  SetupStatus,
  SsoExchangeReq,
  UpdateProfileReq,
  UserInfo,
} from '@/types/auth';
import type { PermissionNode } from '@/types/rbac';
import type { UserPreference } from '@/types/admin';
import { safeRedirect } from '@/utils/redirect';

export function login(payload: LoginReq): Promise<LoginResp> {
  return request<LoginResp>({ url: '/auth/login', method: 'POST', data: payload });
}

export function logout(): Promise<void> {
  return request<void>({ url: '/auth/logout', method: 'POST' });
}

/** 结束由 OIDC 票据兑换建立的本地 + SSO 会话；该接口需要 Bearer 认证。 */
export function ssoLogout(): Promise<void> {
  return request<void>({ url: '/auth/sso/logout', method: 'POST' });
}

/** 查询启用的身份源；失败由调用方静默处理，不影响本地登录。 */
export function getAuthProviders(): Promise<AuthProvidersResp> {
  return request<AuthProvidersResp>({ url: '/auth/providers', method: 'GET' }, { silent: true });
}

/**
 * 构造 OIDC start 跳转地址。start 是 302 流程，不能经 axios 跟随跳转，
 * 否则会丢失浏览器导航语义；这里只附加安全 redirect，不携带任何 token。
 */
export function getSsoStartUrl(provider: AuthProvider, redirect: string): string {
  const hashIndex = provider.loginUrl.indexOf('#');
  const base = hashIndex >= 0 ? provider.loginUrl.slice(0, hashIndex) : provider.loginUrl;
  const hash = hashIndex >= 0 ? provider.loginUrl.slice(hashIndex) : '';
  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}redirect=${encodeURIComponent(safeRedirect(redirect))}${hash}`;
}

/** 用一次性 ticket 换现有本地 access/refresh JWT，响应与本地登录完全一致。 */
export function exchangeSsoTicket(payload: SsoExchangeReq): Promise<LoginResp> {
  return request<LoginResp>({ url: '/auth/sso/exchange', method: 'POST', data: payload }, { silent: true });
}

export function getProfile(): Promise<UserInfo> {
  return request<UserInfo>({ url: '/auth/me', method: 'GET' });
}

export function updateProfile(payload: UpdateProfileReq): Promise<void> {
  return request<void>({ url: '/auth/profile', method: 'PUT', data: payload });
}

export function changePassword(payload: ChangePasswordReq): Promise<void> {
  return request<void>({ url: '/auth/password', method: 'PUT', data: payload });
}

export function getMenus(): Promise<PermissionNode[]> {
  return request<PermissionNode[]>({ url: '/auth/menus', method: 'GET' });
}

/** 初始化引导：四条路径以 docs/02-api-contract.md §1 与内核 builtin/setup 的注册为准 */
export function getSetupStatus(): Promise<SetupStatus> {
  return request<SetupStatus>({ url: '/setup/status', method: 'GET' });
}

export function saveDb(payload: DbConfigForm): Promise<{ restarting?: boolean }> {
  return request<{ restarting?: boolean }>({ url: '/setup/db', method: 'POST', data: payload });
}

export function testDb(payload: DbConfigForm): Promise<{ ok: boolean; latencyMs?: number; text?: string }> {
  return request<{ ok: boolean; latencyMs?: number; text?: string }>({ url: '/setup/db-test', method: 'POST', data: payload });
}

export function runSetup(payload: RunSetupReq): Promise<void> {
  return request<void>({ url: '/setup', method: 'POST', data: payload });
}

export function getPreferences(opts?: RequestOptions): Promise<UserPreference> {
  return request<UserPreference>({ url: '/preferences', method: 'GET' }, opts);
}

export function updatePreferences(payload: UserPreference, opts?: RequestOptions): Promise<void> {
  return request<void>({ url: '/preferences', method: 'PUT', data: payload }, opts);
}
