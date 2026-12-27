/**
 * 细粒度按钮级/视图级权限控制门禁组件
 */
import type { ReactNode } from 'react';
import { useAuthStore } from '@/core/auth';
import type { PermCodeLike } from '@/types/permission';

export interface AuthGateProps {
  /** 需满足的权限码（传数组表示任一满足即可） */
  perm: PermCodeLike | PermCodeLike[];
  /** 无权限时的替代内容（默认 null） */
  fallback?: ReactNode;
  children: ReactNode;
}

export function AuthGate({ perm, fallback = null, children }: AuthGateProps): ReactNode {
  const has = useAuthStore((s) => s.has);

  if (has(perm)) {
    return children;
  }
  return fallback;
}
