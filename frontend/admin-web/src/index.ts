/**
 * @aluka/admin-web 框架公共导出入口
 */

// 顶层应用调度器
export { AdminApp, default as AdminAppDefault } from './App';
export type {
  AdminAppProps,
  AdminRouteConfig,
  AdminStandaloneRouteConfig,
  AdminSystemPageKey,
  AdminSystemPages,
} from './App';

// 基础设施：HTTP 网络层
export {
  http,
  request,
  addAuthFreePaths,
  ApiError,
  NETWORK_ERROR,
  registerAuthClearedListener,
  notifyAuthCleared,
  redirectToLogin,
  clearSession,
  presentError,
  unwrap,
  refreshQueue,
  RefreshQueue,
} from './core/http';
export type { RequestOptions, ApiEnvelope, FlaggedConfig, InternalFlaggedConfig } from './core/http';

// 基础设施：认证与会话
export {
  useAuthStore,
  bootstrapAuth,
  PERM_WILDCARD,
  RequireAuth,
  RedirectIfReady,
  DefaultRedirect,
  FullScreenSpinner,
} from './core/auth';
export type { AuthState, AuthStatus, SsoStatus, RequireAuthProps } from './core/auth';

// 基础设施：外观与主题
export {
  useThemeStore,
  applyTheme,
  getTheme,
  BRANDS,
  BRAND_LABEL,
  FONTS,
  FONT_LABEL,
  HEADER_HEIGHT_DEFAULT,
  HEADER_HEIGHT_MAX,
  HEADER_HEIGHT_MIN,
  HEADER_LAYOUTS,
  HEADER_PADDING_DEFAULT,
  HEADER_PADDING_MAX,
  HEADER_PADDING_MIN,
  MODES,
  PALETTES,
  PALETTE_LABEL,
  RADII,
  RADIUS_LABEL,
  MODAL_PADDING_DEFAULT,
  MODAL_PADDING_MAX,
  MODAL_PADDING_MIN,
  MENU_PADDING_DEFAULT,
  MENU_PADDING_MAX,
  MENU_PADDING_MIN,
  PAGE_MARGIN_DEFAULT,
  PAGE_MARGIN_MAX,
  PAGE_MARGIN_MIN,
  PAGE_PADDING_DEFAULT,
  PAGE_PADDING_MAX,
  PAGE_PADDING_MIN,
  TAB_BAR_BG_DEFAULT,
  TAB_STYLES,
  TAB_STYLE_DEFAULT,
  TAB_STYLE_LABEL,
  THEME_SIZES,
  THEME_SIZE_DEFAULT,
  THEME_SIZE_LABEL,
} from './core/theme';
export type {
  ThemeStoreState,
  ExtendedTabStyle,
  ExtendedThemeSize,
  Brand,
  Font,
  HeaderLayout,
  Mode,
  Palette,
  PersistedTheme,
  Radius,
  TabStyle,
  ThemeSize,
  ThemeState,
} from './core/theme';

// 基础设施：多标签页
export {
  useTabsStore,
  clearTabs,
  closeTab,
  findActiveTabMenu,
  firstTabMenuPath,
  flattenTabMenus,
  getTabEntries,
  openTab,
  publishTabTitle,
  removeTab,
  resolveTabItems,
  retainTabEntries,
  retainTabs,
  retitleTab,
  subscribeTabs,
  syncTabOwner,
  tabTarget,
  upsertTab,
  useNarrowViewport,
  useTabEntries,
  useTabTitle,
} from './core/tabs';
export type { TabsState, PageTabItem, PageTabMenu, TabEntry } from './core/tabs';

// 基础设施：路由与导航模型
export {
  toMenuNodes,
  flattenMenus,
  firstMenuPath,
  findActiveMenu,
} from './core/router';
export type { MenuNode } from './core/router';

// 基础设施：动态参数与特性开关
export {
  useFeatureStore,
  useFeature,
  FeatureGate,
  FEATURES,
} from './core/feature';
export type { FeatureState, FeatureGateProps } from './core/feature';

// 外观与预着色引擎
export {
  getFirstFrameScript,
  applyFirstFrameTheme,
  useAppearanceSync,
  pullAppearance,
  resetAppearanceSync,
} from './appearance';

// 高阶通用组件
export { PageContainer, ErrorBoundary, AuthGate } from './components';
export type { PageContainerProps, ErrorBoundaryProps, AuthGateProps } from './components';

// 统一布局体系
export {
  AdminLayout,
  Sidebar,
  Topbar,
  PageTabs,
  ChangePasswordModal,
} from './layouts';
export type {
  AdminBrandConfig,
  AdminLayoutProps,
  SidebarProps,
  TopbarProps,
  PageTabsProps,
  ChangePasswordModalProps,
} from './layouts';

// 内置系统级视图
export {
  SetupPage,
  LoginPage,
  SsoCallbackPage,
  ProfilePage,
  SettingPage,
  UserPage,
  RolePage,
  PermissionPage,
  AuditPage,
} from './pages';

// 常用 Hooks
export {
  usePermission,
  hasPermission,
  useDebounce,
  useLatest,
  useRequest,
} from './hooks';
export type { PermissionChecker, UseRequestResult } from './hooks';

// 类型与字典
export * from './types';

// API 导出
import * as authApi from './api/auth';
import * as adminApi from './api/admin';
export { authApi, adminApi };
export {
  getAuthProviders,
  getSsoStartUrl,
  exchangeSsoTicket,
  ssoLogout,
} from './api/auth';

// 格式化与基础工具
export {
  cn,
  formatDate,
  formatRelativeTime,
  formatNumber,
  formatCompact,
  formatBytes,
  formatDuration,
  generateUUID,
  generateTraceId,
  getTokens,
  setTokens,
  getAccessToken,
  getRefreshToken,
  isAccessTokenExpired,
  clearTokens,
  setTokenStorageKey,
  setCollapseStorageKey,
} from './utils';
