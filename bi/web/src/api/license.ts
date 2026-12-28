/**
 * 授权管理 API 客户端。
 */
import { request, type RequestOptions } from './http';

export interface LicenseStatus {
  valid: boolean;
  edition?: string;
  editionName?: string;
  licenseId?: string;
  licensee?: string;
  issuedAt?: string;
  expiresAt?: string;
  expired?: boolean;
  quotas?: Record<string, number>;
  features?: string[];
  fingerprint?: string;
  /** 指纹校验模式：grace 宽限（默认，只告警）| enforce 强制（不匹配拒绝） */
  fingerprintMode?: 'grace' | 'enforce';
  fingerprintMatched?: boolean;
  licenseFingerprints?: string[];
  /** 指纹不匹配/未绑定原因（状态页明示）；宽限模式下授权仍有效 */
  fingerprintWarning?: string;
  publicKey?: string;
  keyFingerprint?: string;
  keyExists?: boolean;
  /** 当前授权 V2 元数据（V1 存量缺失） */
  kid?: string;
  seq?: number;
  /** 附加公钥清单（轮换归档旧钥）与全部指纹、实际命中钥指纹 */
  additionalPublicKeys?: string[];
  keyFingerprints?: string[];
  matchedKeyFingerprint?: string;
  clockHighWater?: string;
  revoked?: boolean;
  /** 过期宽限（D8=C）：宽限内 valid 仍 true */
  gracePeriod?: boolean;
  graceDays?: number;
  graceRemainingDays?: number;
  daysToExpiry?: number;
  expiryWarning?: string;
  token?: string;
  message?: string;
}

export interface FingerprintResp {
  fingerprint: string;
}

export interface PublicKeyResp {
  publicKey: string;
  publicKeys?: string[];
  keyFingerprint: string;
  keyFingerprints?: string[];
  keyExists: boolean;
}

/** 获取当前授权状态 */
export const getLicenseStatus = (opts?: RequestOptions) =>
  request<LicenseStatus>({ url: '/license', method: 'GET' }, opts);

/** 导入授权文件 */
export const importLicense = (token: string, opts?: RequestOptions) =>
  request<LicenseStatus>({ url: '/license/import', method: 'POST', data: { token } }, opts);

/** 获取本机机器指纹 */
export const getFingerprint = (opts?: RequestOptions) =>
  request<FingerprintResp>({ url: '/license/fingerprint', method: 'GET' }, opts);

/** 获取公钥信息 */
export const getPublicKey = (opts?: RequestOptions) =>
  request<PublicKeyResp>({ url: '/license/public-key', method: 'GET' }, opts);

/** 更新主公钥（旧主公钥自动保留进附加清单）；publicKeys 省略=保留现有附加清单 */
export const updatePublicKey = (publicKey: string, publicKeys?: string[], opts?: RequestOptions) =>
  request<{ message: string }>(
    { url: '/license/public-key', method: 'PUT', data: publicKeys === undefined ? { publicKey } : { publicKey, publicKeys } },
    opts,
  );