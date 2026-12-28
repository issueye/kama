/**
 * 领域 API：产品 / 客户 / 授权 / 密钥 / 工作台。
 *
 * 用户、角色、权限、审计、设置、偏好等通用接口由 `@aluka/admin-web` 托管（框架内置页直接消费），
 * 本文件只保留本系统业务域接口；http 出口统一用框架的 `request` / `http`，**禁止另起 axios 实例**。
 * 路径与 `docs/02-api-contract.md` §3~§7 逐条对应。
 */
import { http, request, type PageResult } from '@aluka/admin-web';
import type {
  Customer,
  CustomerOption,
  CustomerReq,
  DashboardResp,
  ImportProductReq,
  ImportProductResp,
  KeyStatus,
  LicenseDetail,
  LicenseStatus,
  LicenseSummary,
  ProductDetail,
  ProductOption,
  ProductStatus,
  ProductSummary,
  SignLicenseReq,
  SignLicenseResp,
} from '@/types/admin';

/* ---------- 产品 ---------- */

export interface ProductListReq {
  page?: number;
  pageSize?: number;
  keyword?: string;
  status?: ProductStatus;
}

export function listProducts(params: ProductListReq): Promise<PageResult<ProductSummary>> {
  return request({ url: '/products', method: 'get', params });
}

export function getProduct(id: number): Promise<ProductDetail> {
  return request({ url: `/products/${id}`, method: 'get' });
}

/** 导入注册文件创建产品；同编码已存在时后端按 A0100 拒绝（改用 replaceProduct） */
export function importProduct(payload: ImportProductReq): Promise<ImportProductResp> {
  return request({ url: '/products', method: 'post', data: payload });
}

/** 替换指定产品的注册文件（新文件 system 必须与原编码一致） */
export function replaceProduct(id: number, payload: ImportProductReq): Promise<ImportProductResp> {
  return request({ url: `/products/${id}`, method: 'put', data: payload });
}

export function setProductStatus(id: number, status: ProductStatus): Promise<ProductDetail> {
  return request({ url: `/products/${id}/status`, method: 'put', data: { status } });
}

export function deleteProduct(id: number): Promise<null> {
  return request({ url: `/products/${id}`, method: 'delete' });
}

/** 产品简表：全部产品（含停用）+ 注册文件，按编码升序（仅需登录）；签发下拉由调用方按 status 过滤 */
export function listProductOptions(): Promise<ProductOption[]> {
  return request({ url: '/products/options', method: 'get' });
}

/* ---------- 客户 ---------- */

export interface CustomerListReq {
  page?: number;
  pageSize?: number;
  keyword?: string;
}

export function listCustomers(params: CustomerListReq): Promise<PageResult<Customer>> {
  return request({ url: '/customers', method: 'get', params });
}

export function getCustomer(id: number): Promise<Customer> {
  return request({ url: `/customers/${id}`, method: 'get' });
}

export function createCustomer(payload: CustomerReq): Promise<Customer> {
  return request({ url: '/customers', method: 'post', data: payload });
}

export function updateCustomer(id: number, payload: CustomerReq): Promise<Customer> {
  return request({ url: `/customers/${id}`, method: 'put', data: payload });
}

export function deleteCustomer(id: number): Promise<null> {
  return request({ url: `/customers/${id}`, method: 'delete' });
}

/** 签发下拉：客户简表（仅需登录） */
export function listCustomerOptions(): Promise<CustomerOption[]> {
  return request({ url: '/customers/options', method: 'get' });
}

/* ---------- 授权 ---------- */

export interface LicenseListReq {
  page?: number;
  pageSize?: number;
  keyword?: string;
  edition?: string;
  system?: string;
  status?: LicenseStatus;
  customerId?: number;
}

export function listLicenses(params: LicenseListReq): Promise<PageResult<LicenseSummary>> {
  return request({ url: '/licenses', method: 'get', params });
}

export function getLicense(id: string): Promise<LicenseDetail> {
  return request({ url: `/licenses/${id}`, method: 'get' });
}

export function signLicense(payload: SignLicenseReq): Promise<SignLicenseResp> {
  return request({ url: '/licenses', method: 'post', data: payload });
}

export function verifyLicense(token: string): Promise<{ valid: boolean; payload: Record<string, unknown> }> {
  return request({ url: '/licenses/verify', method: 'post', data: { token } }, { silent: true });
}

export function revokeLicense(id: string, reason: string): Promise<LicenseDetail> {
  return request({ url: `/licenses/${id}/revoke`, method: 'post', data: { reason } });
}

export function restoreLicense(id: string): Promise<LicenseDetail> {
  return request({ url: `/licenses/${id}/restore`, method: 'post' });
}

export function deleteLicense(id: string): Promise<null> {
  return request({ url: `/licenses/${id}`, method: 'delete' });
}

/** 下载走原生窗口（带令牌的 URL 无法用 <a> 简单表达），取 blob 后触发保存 */
export async function downloadLicense(id: string, licenseId: string): Promise<void> {
  const res = await http.get(`/licenses/${id}/download`, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${licenseId}.license`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ---------- 密钥 / 工作台 ---------- */

export function getKeyStatus(): Promise<KeyStatus> {
  return request({ url: '/key', method: 'get' });
}

/** 生成或轮换密钥对；首次生成与轮换同一端点，confirm 显式确认（默认拒绝覆盖） */
export function rotateKey(): Promise<KeyStatus> {
  return request({ url: '/key/rotate', method: 'post', data: { confirm: 'REPLACE' } });
}

/** 把明文私钥原地口令加密（须服务端已注入 LICENSE_KEY_PASSPHRASE） */
export function encryptKey(): Promise<KeyStatus> {
  return request({ url: '/key/encrypt', method: 'post', data: { confirm: 'ENCRYPT' } });
}

export function getDashboard(): Promise<DashboardResp> {
  return request({ url: '/dashboard', method: 'get' });
}
