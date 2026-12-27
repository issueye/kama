/**
 * 令牌与偏好持久化（落盘隔离与容错）
 */

let tokenStorageKey = 'aluka.admin.token';
let collapseStorageKey = 'aluka.admin.sidebar.collapsed';

export function setTokenStorageKey(key: string): void {
  tokenStorageKey = key;
}

export function setCollapseStorageKey(key: string): void {
  collapseStorageKey = key;
}

export function getCollapseStorageKey(): string {
  return collapseStorageKey;
}

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export function getTokens(): StoredTokens | null {
  try {
    const raw = localStorage.getItem(tokenStorageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTokens> | null;
    if (typeof parsed?.accessToken !== 'string' || typeof parsed.refreshToken !== 'string') {
      return null;
    }
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : 0,
    };
  } catch {
    return null;
  }
}

export function setTokens(accessToken: string, refreshToken: string, expiresInSec: number): void {
  try {
    const payload: StoredTokens = {
      accessToken,
      refreshToken,
      expiresAt: Date.now() + expiresInSec * 1000,
    };
    localStorage.setItem(tokenStorageKey, JSON.stringify(payload));
  } catch {
    // 存储失败降级为内存态
  }
}

export function getAccessToken(): string {
  return getTokens()?.accessToken ?? '';
}

export function getRefreshToken(): string {
  return getTokens()?.refreshToken ?? '';
}

export function isAccessTokenExpired(): boolean {
  const tokens = getTokens();
  if (!tokens) return true;
  if (!tokens.expiresAt) return false;
  return Date.now() >= tokens.expiresAt - 10_000;
}

export function clearTokens(): void {
  try {
    localStorage.removeItem(tokenStorageKey);
  } catch {
    // 忽略
  }
}
