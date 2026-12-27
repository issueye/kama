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
  publicKey?: string;
  keyFingerprint?: string;
  keyExists?: boolean;
  token?: string;
  message?: string;
}

export interface FingerprintResp {
  fingerprint: string;
}

export interface PublicKeyResp {
  publicKey: string;
  keyFingerprint: string;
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

/** 更新公钥 */
export const updatePublicKey = (publicKey: string, opts?: RequestOptions) =>
  request<{ message: string }>({ url: '/license/public-key', method: 'PUT', data: { publicKey } }, opts);