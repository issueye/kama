/**
 * 授权管理系统前端入口：使用 `@aluka/admin-web` 的声明式外壳（`AdminApp`）。
 *
 * 登录页、初始化向导、个人中心、用户 / 角色 / 权限 / 审计、系统设置、页签与主题设置
 * 均由框架内置；本文件只声明授权域的业务路由（工作台 / 产品 / 客户 / 授权 / 密钥）。
 * 路径与权限码和后端菜单种子（契约 §12）逐字一致；菜单由 /api/auth/menus 驱动，前端不硬编码。
 */
import type { ReactNode } from 'react';
import { AdminApp, type AdminRouteConfig } from '@aluka/admin-web';
import DashboardPage from '@/pages/dashboard';
import ProductPage from '@/pages/product';
import CustomerPage from '@/pages/customer';
import LicensePage from '@/pages/license';
import KeysPage from '@/pages/keys';
import { PERM } from '@/types/permission';

const routes: AdminRouteConfig[] = [
  { path: '/dashboard', element: <DashboardPage />, perm: PERM.DASHBOARD },
  { path: '/products', element: <ProductPage />, perm: PERM.PRODUCT_LIST },
  { path: '/customers', element: <CustomerPage />, perm: PERM.CUSTOMER_LIST },
  { path: '/licenses', element: <LicensePage />, perm: PERM.LICENSE_LIST },
  { path: '/keys', element: <KeysPage />, perm: PERM.KEY_READ },
];

export function App(): ReactNode {
  return <AdminApp brand={{ title: '授权管理系统' }} routes={routes} defaultDbName="license-admin" />;
}

export default App;
