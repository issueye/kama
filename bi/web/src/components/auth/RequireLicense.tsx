/**
 * 授权门禁（宿主守卫）。
 *
 * 框架不管授权（那是 BI 的领域逻辑：Ed25519 授权文件 + 配额），因此这里以
 * `<AdminApp shellGuard={...}>` 的形式包住**登录后的管理端外壳**：
 * 登录页与初始化向导在外壳之外，未授权的实例照样能登录、能导入授权。
 *
 * 状态来源是 store/license（GET /api/license）；平台设置页是激活入口，自身不受门禁限制。
 */
import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { GlobalLoading } from '@/components/biz/GlobalLoading';
import { useLicenseStore } from '@/store/license';

/** 激活入口所在路径：平台设置（地图 / 大屏默认 / 授权）。 */
export const LICENSE_ENTRY_PATH = '/system/platform';

export function RequireLicense({ children }: { children?: ReactNode }): ReactNode {
  const location = useLocation();
  const status = useLicenseStore((s) => s.status);
  const loading = useLicenseStore((s) => s.loading);
  const check = useLicenseStore((s) => s.check);

  // 首次进入时加载授权状态（store 自带 idle → loading → 终态）。
  useEffect(() => {
    if (status === 'idle' && !loading) {
      void check();
    }
  }, [status, loading, check]);

  if (status === 'idle' || loading) {
    return <GlobalLoading label="正在检查授权状态…" />;
  }

  // 激活入口不受门禁限制，否则无授权时会被自己反复重定向。
  if (location.pathname === LICENSE_ENTRY_PATH) {
    return <>{children}</>;
  }

  if (status !== 'valid') {
    return <Navigate to={LICENSE_ENTRY_PATH} replace />;
  }

  return <>{children}</>;
}
