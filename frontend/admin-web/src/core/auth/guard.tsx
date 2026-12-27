/**
 * 路由守卫与重定向控制器
 */
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Icon, Spinner } from 'chestnut';
import { useAuthStore } from './auth_store';
import { firstMenuPath, toMenuNodes } from '@/core/router/menu_parser';
import type { PermCodeLike } from '@/types/permission';

export function FullScreenSpinner(): ReactNode {
  return (
    <div className="flex h-screen items-center justify-center bg-canvas">
      <Spinner size={22} label="加载中" />
    </div>
  );
}

export interface RequireAuthProps {
  perm?: PermCodeLike;
  children: ReactNode;
}

/**
 * 需登录 + 可选权限码的路由守卫
 */
export function RequireAuth({ perm, children }: RequireAuthProps): ReactNode {
  const status = useAuthStore((s) => s.status);
  const has = useAuthStore((s) => s.has);
  const location = useLocation();

  if (status === 'idle' || status === 'loading') {
    return <FullScreenSpinner />;
  }
  if (status === 'anonymous') {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (perm && !has(perm)) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 py-24 text-ink-3">
        <Icon name="lock" size={32} />
        <p className="text-13">当前账号没有该页面的访问权限，请联系管理员分配</p>
      </div>
    );
  }
  return children;
}

/**
 * 登录后访问公开页面（如 /login）自动重定向回后台
 */
export function RedirectIfReady({ children }: { children: ReactNode }): ReactNode {
  const status = useAuthStore((s) => s.status);
  const menus = useAuthStore((s) => s.menus);

  if (status === 'ready') {
    const target = firstMenuPath(toMenuNodes(menus));
    return <Navigate to={target} replace />;
  }
  return children;
}

/**
 * 根路径 `/` 默认重定向分发
 */
export function DefaultRedirect(): ReactNode {
  const status = useAuthStore((s) => s.status);
  const menus = useAuthStore((s) => s.menus);

  if (status === 'idle' || status === 'loading') {
    return <FullScreenSpinner />;
  }
  if (status === 'anonymous') {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={firstMenuPath(toMenuNodes(menus))} replace />;
}
