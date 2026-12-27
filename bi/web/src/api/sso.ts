/**
 * BI 的最小 SSO 兼容层。
 *
 * 共享 AdminWeb 已提供通用认证 store；这里只补齐 BI 宿主需要的协议适配：
 * 共享 SSO Module 的 providers 当前返回数组，通用客户端期望 `{ providers, localLoginEnabled }`。
 * 适配层不会保存 IdP token，也不会把 token 放入 URL；start 仅构造同源导航地址。
 */
import {
  getSsoStartUrl,
  request,
  type AuthProvider,
  type AuthProvidersResp,
} from '@aluka/admin-web';

interface RawProvider {
  id?: string;
  name?: string;
  enabled?: boolean;
  loginUrl?: string;
  deviceEnabled?: boolean;
}

function normalizeProvider(raw: RawProvider): AuthProvider | null {
  const id = raw.id?.trim() || 'base';
  if (raw.enabled === false) return null;
  return {
    id,
    name: raw.name?.trim() || '统一身份',
    loginUrl: raw.loginUrl?.trim() || `/api/auth/sso/${encodeURIComponent(id)}/start`,
    deviceEnabled: raw.deviceEnabled !== false,
  };
}

export async function getBIProviders(): Promise<AuthProvidersResp> {
  const raw = await request<RawProvider[] | { providers?: RawProvider[]; localLoginEnabled?: boolean }>({
    url: '/auth/providers',
    method: 'GET',
  }, { silent: true });
  const list = Array.isArray(raw) ? raw : (raw.providers ?? []);
  return {
    providers: list.map(normalizeProvider).filter((item): item is AuthProvider => item !== null),
    localLoginEnabled: Array.isArray(raw) ? true : raw.localLoginEnabled !== false,
  };
}

export function getBISsoStartUrl(provider: AuthProvider, redirect = ''): string {
  return getSsoStartUrl(provider, redirect);
}
