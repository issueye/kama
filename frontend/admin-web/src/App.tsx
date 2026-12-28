/**
 * 框架顶层调度器：<AdminApp />
 *
 * 声明式装配：登录状态自动判定、向导感知、403 路由守卫、多标签页调度、外观抽屉、个人中心、改密弹窗。
 */
import { useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { bootstrapAuth, useAuthStore, RequireAuth, RedirectIfReady, DefaultRedirect } from '@/core/auth';
import { useAppearanceSync } from '@/appearance';
import { AdminLayout, type AdminBrandConfig } from '@/layouts/AdminLayout';
import LoginPage from '@/pages/login/LoginPage';
import SsoCallbackPage from '@/pages/sso/SsoCallbackPage';
import SetupPage from '@/pages/setup/SetupPage';
import ProfilePage from '@/pages/profile/ProfilePage';
import SettingPage from '@/pages/setting/SettingPage';
import { UserPage, RolePage, PermissionPage, AuditPage } from '@/pages/rbac';
import { PERM, type PermCodeLike } from '@/types/permission';
import type { PageTabMenu } from 'chestnut';

export interface AdminRouteConfig {
  path: string;
  element: ReactNode;
  perm?: PermCodeLike;
}

/** 可由宿主覆盖的内置系统页键；新增系统页时在此扩展。 */
export type AdminSystemPageKey = 'user' | 'role' | 'permission';

/** 内置系统页覆盖集合，键值均为待渲染的 React 节点。 */
export type AdminSystemPages = Partial<Record<AdminSystemPageKey, ReactNode>>;

/**
 * 独立于管理端外壳的路由：挂在同一个 Router 下，但**不套 AdminLayout**。
 * 典型场景：全屏设计器 / 编辑器、免登录的大屏投放页、独立错误页。
 */
export interface AdminStandaloneRouteConfig {
  path: string;
  element: ReactNode;
  /** 需要的权限码；省略表示「登录即可」。anonymous 为 true 时忽略本字段。 */
  perm?: PermCodeLike;
  /** 完全匿名：不做登录与权限判定（身份由业务侧自证，如投放令牌）。 */
  anonymous?: boolean;
}

export interface AdminAppProps {
  /** 品牌与系统基础信息 */
  brand: AdminBrandConfig;
  /** 声明式注册的业务页面路由集合（挂在管理端外壳内） */
  routes?: AdminRouteConfig[];
  /** 外壳之外的独立路由（全屏页 / 免登录通道 / 错误页） */
  standaloneRoutes?: AdminStandaloneRouteConfig[];
  /** 包裹管理端外壳的守卫（如宿主授权门禁）；只作用于登录后的管理端，不影响 /login 与 /setup */
  shellGuard?: (shell: ReactNode) => ReactNode;
  /** 未命中任何路由时的兜底页面；缺省重定向到首页 */
  notFound?: ReactNode;
  /** 按需覆盖内置系统页；未提供的键继续使用框架默认页面 */
  systemPages?: AdminSystemPages;
  /** 额外登记到标签页但不在侧栏主树中的菜单项 */
  extraMenus?: PageTabMenu[];
  /** 顶栏右侧自定义插槽 */
  topbarExtra?: ReactNode;
  /** 是否启用页面多标签栏（默认 true） */
  enableTabs?: boolean;
  /** 脏页离开确认（宿主注入）：标签栏关闭/离开当前页前先确认；不传不拦截 */
  confirmLeave?: (proceed: () => void) => void;
  /** 数据库单文件默认名称（用于向导初始化） */
  defaultDbName?: string;
}

export function AdminApp({
  brand,
  routes = [],
  standaloneRoutes = [],
  shellGuard,
  notFound,
  systemPages = {},
  extraMenus,
  topbarExtra,
  enableTabs = true,
  confirmLeave,
  defaultDbName,
}: AdminAppProps): ReactNode {
  const userId = useAuthStore((s) => s.user?.id);

  // 启动时初始化认证态
  useEffect(() => {
    bootstrapAuth();
  }, []);

  // 账户级外观配置云端同步
  useAppearanceSync(userId);

  const shell = (
    <AdminLayout
      brand={brand}
      extraMenus={extraMenus}
      topbarExtra={topbarExtra}
      enableTabs={enableTabs}
      confirmLeave={confirmLeave}
    />
  );

  return (
    <Routes>
      <Route
        path="/login"
        element={
          <RedirectIfReady>
            <LoginPage brand={brand} />
          </RedirectIfReady>
        }
      />
      <Route path="/setup" element={<SetupPage brand={brand} defaultDbName={defaultDbName} />} />
      <Route path="/sso/callback" element={<SsoCallbackPage />} />
      <Route element={shellGuard ? shellGuard(shell) : shell}>
        <Route path="/" element={<DefaultRedirect />} />
        <Route
          path="/profile"
          element={
            <RequireAuth>
              <ProfilePage />
            </RequireAuth>
          }
        />
        <Route
          path="/system/setting"
          element={
            <RequireAuth perm={PERM.SYSTEM_SETTING_READ}>
              <SettingPage />
            </RequireAuth>
          }
        />
        <Route
          path="/system/user"
          element={
            <RequireAuth perm={PERM.USER_READ}>
              {systemPages.user ?? <UserPage />}
            </RequireAuth>
          }
        />
        <Route
          path="/system/role"
          element={
            <RequireAuth perm={PERM.ROLE_READ}>
              {systemPages.role ?? <RolePage />}
            </RequireAuth>
          }
        />
        <Route
          path="/system/permission"
          element={
            <RequireAuth perm={PERM.PERMISSION_READ}>
              {systemPages.permission ?? <PermissionPage />}
            </RequireAuth>
          }
        />
        <Route
          path="/system/audit"
          element={
            <RequireAuth perm={PERM.AUDIT_READ}>
              <AuditPage />
            </RequireAuth>
          }
        />

        {/* 业务端声明式挂载的路由 */}
        {routes.map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={<RequireAuth perm={route.perm}>{route.element}</RequireAuth>}
          />
        ))}
      </Route>

      {/* 外壳之外的独立路由：全屏页与免登录通道（anonymous 时不做登录/权限判定） */}
      {standaloneRoutes.map((route) => (
        <Route
          key={route.path}
          path={route.path}
          element={
            route.anonymous ? (
              route.element
            ) : (
              <RequireAuth perm={route.perm}>{route.element}</RequireAuth>
            )
          }
        />
      ))}

      {notFound ? <Route path="*" element={notFound} /> : <Route path="*" element={<Navigate to="/" replace />} />}
    </Routes>
  );
}

export default AdminApp;
