/**
 * BI 的登录态出口：状态、令牌与权限通配判定都由框架维护。
 *
 * 业务页面继续 `import { useAuthStore } from '@/store/auth'`；框架已把用户/菜单/权限
 * 与静默刷新收敛为一份实现（@aluka/admin-web 的 core/auth），宿主不再自建。
 */
export {
  PERM_WILDCARD,
  bootstrapAuth,
  useAuthStore,
} from '@aluka/admin-web';
export type { AuthState, AuthStatus } from '@aluka/admin-web';

// BI 宿主保留的最小 SSO API 出口；ticket 兑换仍调用共享 auth store，
// 由其负责写入 BI 本地 access/refresh 并重新拉取 profile/menu。
export { getBIProviders, getBISsoStartUrl } from '@/api/sso';
