/**
 * 登录回跳安全处理。
 *
 * OIDC 回调只允许站内相对路径；同时移除常见的 token 查询参数，避免把
 * 认证凭据带到授权跳转 URL 或最终页面。ticket 只从当前 callback URL 读取，
 * 不写入这里。
 */
const TOKEN_QUERY_KEYS = new Set([
  'access_token',
  'refresh_token',
  'id_token',
  'token',
  'accessToken',
  'refreshToken',
  'idToken',
]);

const TOKEN_HASH_PATTERN = /(?:access|refresh|id)[_-]?token/i;

export const SSO_REDIRECT_STORAGE_KEY = 'aluka.admin.sso.redirect';

export function safeRedirect(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';

  const origin = typeof window === 'undefined' ? 'http://admin-web.local' : window.location.origin;
  try {
    const parsed = new URL(raw, origin);
    if (parsed.origin !== origin || parsed.username || parsed.password) return '/';
    for (const key of [...parsed.searchParams.keys()]) {
      if (TOKEN_QUERY_KEYS.has(key)) parsed.searchParams.delete(key);
    }
    const hash = TOKEN_HASH_PATTERN.test(parsed.hash) ? '' : parsed.hash;
    return `${parsed.pathname}${parsed.search}${hash}` || '/';
  } catch {
    return '/';
  }
}

export function rememberSsoRedirect(redirect: string): void {
  try {
    sessionStorage.setItem(SSO_REDIRECT_STORAGE_KEY, safeRedirect(redirect));
  } catch {
    // sessionStorage 不可用时，callback 仍可回退到站内根路径。
  }
}

export function readSsoRedirect(): string | null {
  try {
    return sessionStorage.getItem(SSO_REDIRECT_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearSsoRedirect(): void {
  try {
    sessionStorage.removeItem(SSO_REDIRECT_STORAGE_KEY);
  } catch {
    // 忽略存储异常。
  }
}
