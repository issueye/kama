/**
 * BI 业务系统入口：声明式装配（@aluka/admin-web 的 <AdminApp />）。
 *
 * 框架负责登录/向导/外壳/标签页/主题外观/个人中心与系统管理页；
 * 本文件只声明三件事：
 *   - routes：挂在外壳内的业务页面（大屏、数据源、数据集、模板、组合、资源、公告、部门、字典、平台设置）；
 *   - standaloneRoutes：外壳之外的全屏页（设计器、预览、免登录投放）与错误页；
 *   - shellGuard：授权门禁（BI 领域逻辑，未授权时把管理端拦到平台设置页）。
 */
import { Suspense, lazy, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AdminApp,
  RequireAuth,
  type AdminRouteConfig,
  type AdminStandaloneRouteConfig,
} from '@aluka/admin-web';
import { GlobalLoading } from '@/components/biz/GlobalLoading';
import { LanguageSwitch } from '@/components/biz/LanguageSwitch';
import { UnsavedGuard } from '@/components/biz/UnsavedGuard';
import { useLeaveConfirm } from '@/hooks/useLeaveConfirm';
import { RequireLicense } from '@/components/auth/RequireLicense';
import { BILoginPage } from '@/pages/auth/LoginPage';
import { BISsoCallbackPage } from '@/pages/auth/SsoCallbackPage';
import { resolvePublishToken } from '@/router/publishToken';
import { PERM } from '@/types/permission';

const DashboardPage = lazy(() => import('@/pages/dashboard'));
const ScreenListPage = lazy(() => import('@/pages/bi/screen-list'));
const TemplateListPage = lazy(() => import('@/pages/bi/template'));
const CompositeListPage = lazy(() => import('@/pages/bi/composite'));
const AssetListPage = lazy(() => import('@/pages/bi/asset'));
const AnnouncePage = lazy(() => import('@/pages/bi/announce'));
const DatasourcePage = lazy(() => import('@/pages/bi/datasource'));
const DatasetPage = lazy(() => import('@/pages/bi/dataset'));
const DatasetEditPage = lazy(() => import('@/pages/bi/dataset-edit'));
const DesignerPage = lazy(() => import('@/pages/bi/designer'));
const ScreenViewPage = lazy(() => import('@/pages/bi/screen-view'));
const UserPage = lazy(() => import('@/pages/system/user'));
const RolePage = lazy(() => import('@/pages/system/role'));
const PermissionPage = lazy(() => import('@/pages/system/permission'));
const DeptPage = lazy(() => import('@/pages/system/dept'));
const DictPage = lazy(() => import('@/pages/system/dict'));
const PlatformSettingsPage = lazy(() => import('@/pages/system/platform'));
const ForbiddenPage = lazy(() => import('@/pages/error/Forbidden'));
const NotFoundPage = lazy(() => import('@/pages/error/NotFound'));

/** 懒加载页面的统一过渡：路由级分包，进入页面时才拉取该页代码。 */
const page = (node: ReactNode, fallback?: ReactNode): ReactNode => (
  <Suspense fallback={fallback ?? <GlobalLoading />}>{node}</Suspense>
);

/**
 * 投放门（DOC-04 §3.19）：URL 带非空 token 即走免登录投放通道；
 * 不带 token 时**原样**走「登录 + bi:screen:view」旧链路，既有鉴权口径不变。
 */
function ScreenViewGate(): ReactNode {
  const { search } = useLocation();
  const publishToken = resolvePublishToken(search);
  const element = page(<ScreenViewPage mode="view" publishToken={publishToken} />);

  if (publishToken) return element;
  return <RequireAuth perm={PERM.SCREEN_VIEW}>{element}</RequireAuth>;
}

const routes: AdminRouteConfig[] = [
  { path: '/dashboard', element: page(<DashboardPage />), perm: PERM.DASHBOARD },
  { path: '/bi/screen', element: page(<ScreenListPage />), perm: PERM.SCREEN_LIST },
  { path: '/bi/template', element: page(<TemplateListPage />), perm: PERM.TEMPLATE_LIST },
  { path: '/bi/composite', element: page(<CompositeListPage />), perm: PERM.COMPOSITE_LIST },
  { path: '/bi/asset', element: page(<AssetListPage />), perm: PERM.ASSET_LIST },
  { path: '/bi/announce', element: page(<AnnouncePage />), perm: PERM.ANNOUNCE_LIST },
  { path: '/bi/datasource', element: page(<DatasourcePage />), perm: PERM.DATASOURCE_LIST },
  { path: '/bi/dataset', element: page(<DatasetPage />), perm: PERM.DATASET_LIST },
  { path: '/bi/dataset/:id', element: page(<DatasetEditPage />), perm: PERM.DATASET_LIST },
  { path: '/system/dept', element: page(<DeptPage />), perm: PERM.DEPT_LIST },
  { path: '/system/dict', element: page(<DictPage />), perm: PERM.DICT_LIST },
  { path: '/system/platform', element: page(<PlatformSettingsPage />), perm: PERM.PLATFORM },
];

const standaloneRoutes: AdminStandaloneRouteConfig[] = [
  // 设计器：全屏分支，不套管理端外壳（像素级控制 + 无侧栏干扰）。
  { path: '/bi/screen/:id/design', element: page(<DesignerPage />), perm: PERM.SCREEN_DESIGN },
  // 预览：全屏，需要「能查看大屏」。
  { path: '/screen/:id/preview', element: page(<ScreenViewPage mode="preview" />), perm: PERM.SCREEN_VIEW },
  // 投放：带 token 时完全匿名（身份由投放令牌自证），不带 token 时按登录 + 权限校验。
  { path: '/screen/:id/view', element: <ScreenViewGate />, anonymous: true },
  { path: '/403', element: page(<ForbiddenPage />) },
  { path: '/404', element: page(<NotFoundPage />) },
];

export function App(): ReactNode {
  const location = useLocation();
  // 标签栏关闭/离开脏页确认：框架 PageTabs 经 confirmLeave 注入（P3-5 关闭 §6 缺口）
  const confirmLeave = useLeaveConfirm();

  // BI 保留自有登录页与 ticket callback，公共 AdminWeb 只复用认证 store、
  // profile/menu/bootstrap 和业务外壳，避免为 SSO 一次性迁移全部页面。
  if (location.pathname === '/login') return <BILoginPage />;
  if (location.pathname === '/sso/callback') return <BISsoCallbackPage />;

  return (
    <AdminApp
      brand={{ title: 'BI 大屏系统' }}
      routes={routes}
      standaloneRoutes={standaloneRoutes}
      shellGuard={(shell) => (
        <RequireLicense>
          <UnsavedGuard />
          {shell}
        </RequireLicense>
      )}
      systemPages={{
        user: page(<UserPage />),
        role: page(<RolePage />),
        permission: page(<PermissionPage />),
      }}
      topbarExtra={<LanguageSwitch />}
      confirmLeave={confirmLeave}
      notFound={page(<NotFoundPage />)}
      defaultDbName="bi"
    />
  );
}

export default App;
