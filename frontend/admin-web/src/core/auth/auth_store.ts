/**
 * 认证与权限状态管理（Zustand useAuthStore）
 *
 * 状态机：idle -> loading -> ready | anonymous
 * 令牌持久化在 localStorage，用户信息与权限每次重新拉取以保证最新。
 */
import { create } from 'zustand';
import {
  exchangeSsoTicket as exchangeSsoTicketApi,
  getAuthProviders,
  getMenus,
  getProfile,
  login as loginApi,
  logout as logoutApi,
  ssoLogout,
} from '@/api/auth';
import { useFeatureStore } from '@/core/feature';
import { ApiError, NETWORK_ERROR, registerAuthClearedListener } from '@/core/http';
import type { LoginReq } from '@/types/auth';
import { ERR } from '@/types/common';
import { clearTokens, getAccessToken, getRefreshToken, setTokens } from '@/utils/storage';
import type { AuthState } from './types';

/**
 * 超管通配码：后端对超管返回 `["*"]`（契约 §3）。
 *
 * 判定时按「拥有全部权限」处理，**不要展开成本端静态 `PERM` 码表**——框架的码表里没有宿主自定义的业务码
 * （如 `example:announce:list`），一展开就会把超管挡在业务页面之外。
 */
export const PERM_WILDCARD = '*';

const readTokens = (): { accessToken: string | null; refreshToken: string | null } => ({
  accessToken: getAccessToken() || null,
  refreshToken: getRefreshToken() || null,
});

const AUTH_FATAL: string[] = [
  ERR.UNAUTHORIZED,
  ERR.TOKEN_INVALID,
  ERR.LOGIN_FAILED,
  ERR.ACCOUNT_DISABLED,
];

const PROFILE_RETRY_COOLDOWN_MS = 5000;
let profileLastFailedAt = 0;
let providersPromise: Promise<void> | null = null;
let ssoExchangePromise: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  // 初始态**不读**存储：宿主在 main.tsx 里 `setTokenStorageKey('宿主.token')` 之后再挂载应用，
  // 而模块求值早于该调用——在这里读会读到框架默认键，表现为「刷新即掉线」。
  // 令牌由 bootstrapAuth() 惰性装载（AdminApp 挂载时调用，那时宿主键已生效）。
  accessToken: null,
  refreshToken: null,
  user: null,
  menus: [],
  permissions: new Set<string>(),
  status: 'idle',
  providers: [],
  providersLoading: false,
  providersLoaded: false,
  providersError: null,
  localLoginEnabled: true,
  ssoStatus: 'idle',
  ssoAuthenticated: false,

  loadProviders() {
    if (get().providersLoaded) return Promise.resolve();
    if (providersPromise) return providersPromise;

    const promise = (async () => {
      set({ providersLoading: true, providersError: null });
      try {
        const response = await getAuthProviders();
        set({
          providers: response.providers ?? [],
          localLoginEnabled: response.localLoginEnabled !== false,
          providersLoaded: true,
          providersLoading: false,
        });
      } catch (error) {
        set({
          providers: [],
          providersLoaded: false,
          providersLoading: false,
          providersError: error instanceof Error ? error.message : '身份源加载失败',
        });
      }
    })();

    providersPromise = promise;
    void promise.then(
      () => {
        if (providersPromise === promise) providersPromise = null;
      },
      () => {
        if (providersPromise === promise) providersPromise = null;
      },
    );
    return promise;
  },

  async login(payload: LoginReq) {
    const resp = await loginApi(payload);
    setTokens(resp.accessToken, resp.refreshToken, resp.expiresIn);
    profileLastFailedAt = 0;
    set({
      accessToken: resp.accessToken,
      refreshToken: resp.refreshToken,
      ssoStatus: 'idle',
      ssoAuthenticated: false,
    });
    await get().fetchProfile();
  },

  exchangeSsoTicket(ticket: string) {
    if (get().ssoAuthenticated) return Promise.resolve();
    if (ssoExchangePromise) return ssoExchangePromise;

    set({ ssoStatus: 'exchanging', ssoAuthenticated: false });
    const promise = (async () => {
      try {
        const resp = await exchangeSsoTicketApi({ ticket });
        setTokens(resp.accessToken, resp.refreshToken, resp.expiresIn);
        profileLastFailedAt = 0;
        set({ accessToken: resp.accessToken, refreshToken: resp.refreshToken });
        await get().fetchProfile();
        set({ ssoStatus: 'authenticated', ssoAuthenticated: true });
      } catch (error) {
        set({ ssoStatus: 'error', ssoAuthenticated: false });
        throw error;
      }
    })();

    ssoExchangePromise = promise;
    void promise.then(
      () => {
        if (ssoExchangePromise === promise) ssoExchangePromise = null;
      },
      () => {
        if (ssoExchangePromise === promise) ssoExchangePromise = null;
      },
    );
    return promise;
  },

  async fetchProfile() {
    if (get().status === 'loading') return;
    if (Date.now() - profileLastFailedAt < PROFILE_RETRY_COOLDOWN_MS) {
      throw new ApiError(NETWORK_ERROR, '网络异常，请稍后重试', 0);
    }
    set({ status: 'loading' });
    try {
      const [user, menus] = await Promise.all([getProfile(), getMenus()]);
      void useFeatureStore.getState().fetchFeatures().catch(() => undefined);
      profileLastFailedAt = 0;
      set({
        user,
        menus,
        permissions: new Set(user.permissions ?? []),
        status: 'ready',
        ...readTokens(),
      });
    } catch (error) {
      profileLastFailedAt = Date.now();
      if (error instanceof ApiError && AUTH_FATAL.includes(error.code)) {
        get().reset();
      } else {
        set({ status: 'anonymous' });
      }
      throw error;
    }
  },

  logout() {
    const request = get().ssoAuthenticated ? ssoLogout() : logoutApi();
    void request.catch(() => undefined);
    get().reset();
  },

  reset() {
    clearTokens();
    useFeatureStore.getState().reset();
    set({
      accessToken: null,
      refreshToken: null,
      user: null,
      menus: [],
      permissions: new Set<string>(),
      status: 'anonymous',
      ssoStatus: 'idle',
      ssoAuthenticated: false,
    });
  },

  has(code) {
    const { permissions } = get();
    if (permissions.size === 0) return false;
    if (permissions.has(PERM_WILDCARD)) return true;
    const list = Array.isArray(code) ? code : [code];
    return list.some((item) => permissions.has(String(item)));
  },
}));

registerAuthClearedListener(() => {
  useAuthStore.getState().reset();
});

export function bootstrapAuth(): void {
  // 先按（宿主已设置的）存储键装载令牌，再判定状态：这一步必须发生在这里而不是模块初始化期。
  useAuthStore.setState(readTokens());

  const state = useAuthStore.getState();
  if (state.status !== 'idle') return;
  if (!state.accessToken) {
    useAuthStore.setState({ status: 'anonymous' });
    return;
  }
  void state.fetchProfile().catch(() => undefined);
}
