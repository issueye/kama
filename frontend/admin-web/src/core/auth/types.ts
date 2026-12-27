import type { AuthProvider, LoginReq, UserInfo } from '@/types/auth';
import type { PermCodeLike } from '@/types/permission';
import type { PermissionNode } from '@/types/rbac';

export type AuthStatus = 'idle' | 'loading' | 'ready' | 'anonymous';
export type SsoStatus = 'idle' | 'exchanging' | 'authenticated' | 'error';

export interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: UserInfo | null;
  menus: PermissionNode[];
  permissions: Set<string>;
  status: AuthStatus;
  providers: AuthProvider[];
  providersLoading: boolean;
  providersLoaded: boolean;
  providersError: string | null;
  localLoginEnabled: boolean;
  ssoStatus: SsoStatus;
  ssoAuthenticated: boolean;
  loadProviders: () => Promise<void>;
  login: (payload: LoginReq) => Promise<void>;
  exchangeSsoTicket: (ticket: string) => Promise<void>;
  fetchProfile: () => Promise<void>;
  logout: () => void;
  reset: () => void;
  has: (code: PermCodeLike | PermCodeLike[]) => boolean;
}
