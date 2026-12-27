/**
 * 认证与初始化向导契约类型
 */

export interface LoginReq {
  username: string;
  password: string;
}

export interface LoginResp {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthProvider {
  id: string;
  name: string;
  /** 后端提供的同源授权入口或已配置的授权 URL。 */
  loginUrl: string;
  deviceEnabled: boolean;
}

export interface AuthProvidersResp {
  providers: AuthProvider[];
  localLoginEnabled: boolean;
}

export interface SsoExchangeReq {
  /** 仅后端签发的一次性短 TTL ticket，不得替换为 IdP token。 */
  ticket: string;
}

export interface RefreshReq {
  refreshToken: string;
}

export interface RefreshResp {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}

export interface UserInfo {
  id: number;
  username: string;
  nickname: string;
  email: string;
  phone: string;
  status: number;
  roles: string[];
  permissions: string[];
  lastLoginIp?: string;
  lastLoginTime?: string;
  createdAt?: string;
}

export interface UpdateProfileReq {
  nickname?: string;
  email?: string;
  phone?: string;
}

export interface ChangePasswordReq {
  oldPassword: string;
  newPassword: string;
}

export type DbDriver = 'sqlite' | 'mysql' | 'postgres' | 'sqlserver';

export interface DbConfigForm {
  driver: DbDriver;
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  password?: string;
  path?: string;
  sslMode?: string;
}

export interface SetupStatus {
  dbConfigured: boolean;
  initialized: boolean;
  driver?: string;
  database?: string;
  userCount?: number;
}

export interface RunSetupReq {
  username: string;
  password: string;
  nickname?: string;
  email?: string;
}
