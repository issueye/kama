/**
 * 权限判断 Hook 与纯函数
 *
 * 唯一事实源是 useAuthStore.permissions，禁止按角色名分支！
 */
import { useCallback } from 'react';
import { useAuthStore } from '@/core/auth';
import type { PermCodeLike } from '@/types/permission';

export interface PermissionChecker {
  has: (code: PermCodeLike) => boolean;
  hasAny: (codes: PermCodeLike[]) => boolean;
  hasAll: (codes: PermCodeLike[]) => boolean;
  cannot: (code: PermCodeLike) => boolean;
}

export function usePermission(): PermissionChecker {
  // 复用 store.has：超管通配（`*`）等判定语义只在这一处实现，避免两套逻辑判定不一致
  const has = useAuthStore((state) => state.has);
  const hasAny = useCallback((codes: PermCodeLike[]) => codes.some((code) => has(code)), [has]);
  const hasAll = useCallback((codes: PermCodeLike[]) => codes.every((code) => has(code)), [has]);
  const cannot = useCallback((code: PermCodeLike) => !has(code), [has]);

  return { has, hasAny, hasAll, cannot };
}

export function hasPermission(code: PermCodeLike | PermCodeLike[]): boolean {
  return useAuthStore.getState().has(code);
}
