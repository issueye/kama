/**
 * 授权管理系统领域契约类型 —— 与 `docs/02-api-contract.md` §3~§7 的出参逐字段对应。
 *
 * 通用类型（分页包络 / 统一响应 / 用户与角色信息等）由 `@aluka/admin-web` 提供，
 * 本文件只声明本系统的领域类型（产品、客户、授权、密钥、工作台）。
 */

/** RFC3339 时间字符串（后端 time.Time 的 JSON 形态） */
export type Rfc3339 = string;

/** 角色定义（GET /api/roles 列表项） */
export interface Role {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  builtin: boolean;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
  userCount: number;
}

/** 角色下拉选项（GET /api/roles/options，仅需登录） */
export interface RoleOption {
  id: string;
  name: string;
}

/** 权限定义（GET /api/permissions 按组返回） */
export interface PermissionDef {
  code: string;
  name: string;
  group: string;
}

export interface PermissionGroup {
  group: string;
  items: PermissionDef[];
}

/* ---------- 产品（注册文件驱动的可签发系统） ---------- */

/** 注册文件：版本预设（配额 / 功能矩阵） */
export interface RegistryEdition {
  name: string;
  quotas: Record<string, number>;
  features: string[];
}

/** 注册文件：配额键定义 */
export interface RegistryQuotaDef {
  label: string;
  unit?: string;
}

/** 注册文件：功能键定义 */
export interface RegistryFeatureDef {
  label: string;
}

/** 注册文件：受配额限制的资源路径 */
export interface RegistryQuotaResource {
  quotaKey: string;
  pathPattern: string;
}

/** 注册文件对象（与根 docs/注册文件格式规范.md 逐字段一致） */
export interface Registry {
  system: string;
  systemName: string;
  version: string;
  editions: Record<string, RegistryEdition>;
  quotaDefs: Record<string, RegistryQuotaDef>;
  featureDefs: Record<string, RegistryFeatureDef>;
  quotaResources?: RegistryQuotaResource[];
}

/** 产品状态 */
export type ProductStatus = 'enabled' | 'disabled';

/** 产品摘要（GET /api/products 列表项） */
export interface ProductSummary {
  id: number;
  code: string;
  name: string;
  version: string;
  status: ProductStatus;
  editionCount: number;
  quotaCount: number;
  featureCount: number;
  resourceCount: number;
  licenseCount: number;
  remark: string;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** 产品详情 = 摘要 + 解析后的完整注册文件（签发表单按它动态渲染） */
export interface ProductDetail extends ProductSummary {
  registry: Registry;
}

/**
 * 产品简表（GET /api/products/options，含停用产品；仅需登录）。
 * 签发表单 / 授权列表筛选 / 版本名翻译共用这一份数据源，不要求 product:list。
 */
export interface ProductOption {
  code: string;
  name: string;
  version: string;
  status: ProductStatus;
  /** 落库注册文件损坏时为 null（签发前需在产品管理重新导入） */
  registry: Registry | null;
}

/** 导入 / 替换注册文件入参：content 与 registry 二选一 */
export interface ImportProductReq {
  content?: string;
  registry?: Registry;
  remark?: string;
}

/** 导入 / 替换响应；created=false 表示覆盖了同编码产品 */
export interface ImportProductResp {
  product: ProductDetail;
  created: boolean;
}

/* ---------- 客户 ---------- */

/** 客户视图（GET /api/customers） */
export interface Customer {
  id: number;
  name: string;
  contact: string;
  phone: string;
  email: string;
  remark: string;
  licenseCount: number;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** 客户简表（GET /api/customers/options） */
export interface CustomerOption {
  id: number;
  name: string;
}

/** 客户新建 / 修改入参 */
export interface CustomerReq {
  name: string;
  contact?: string;
  phone?: string;
  email?: string;
  remark?: string;
}

/** 授权视图里的客户摘要 */
export interface CustomerRef {
  id: number;
  name: string;
}

/* ---------- 授权 ---------- */

/** 授权记录台账状态 */
export type LicenseStatus = 'active' | 'revoked';

/** 授权记录摘要（列表/详情/工作台共用；Expired 由后端按当前时间计算） */
export interface LicenseSummary {
  id: string;
  licenseId: string;
  /** 产品编码（注册文件的 system） */
  system: string;
  productName: string;
  edition: string;
  licensee: string;
  customer: CustomerRef | null;
  quotas: Record<string, number>;
  features: string[];
  issuedAt: Rfc3339;
  expiresAt: Rfc3339 | null;
  fingerprints: string[];
  notes: string;
  status: LicenseStatus;
  revokedAt: Rfc3339 | null;
  revokedBy: string;
  revokeReason: string;
  keyFingerprint: string;
  /** V2 签发公钥标识 / 单调序号（存量 V1 记录缺失） */
  kid?: string;
  seq?: number;
  createdBy: string;
  createdAt: Rfc3339;
  expired: boolean;
}

/** 授权详情 = 摘要 + 授权文件原文 */
export interface LicenseDetail extends LicenseSummary {
  token: string;
}

/** 签发响应：新授权 + 软提示 */
export interface SignLicenseResp {
  license: LicenseDetail;
  warnings: string[];
}

/** 签发入参（POST /api/licenses）；system 必填（产品编码）；expiresAt 为空默认短周期 90 天，永久须 permanentConfirmed */
export interface SignLicenseReq {
  system: string;
  customerId?: number;
  licenseId?: string;
  edition: string;
  licensee: string;
  quotas?: Record<string, number>;
  /** null / 省略 = 跟随版本预设 */
  features?: string[] | null;
  issuedAt?: string;
  expiresAt?: string | null;
  permanentConfirmed?: boolean;
  fingerprints?: string[];
  notes?: string;
}

/* ---------- 密钥 / 工作台 ---------- */

/** 密钥状态（GET /api/key；换钥与工作台共用） */
export interface KeyStatus {
  algorithm: string;
  keyPath: string;
  pubPath: string;
  keyExists: boolean;
  pubExists: boolean;
  publicKey: string;
  fingerprint: string;
  kid?: string;
  /** 轮换归档的旧公钥（分发到验签端附加公钥清单，旧授权重叠期继续可验） */
  archivedPublicKeys?: Array<{ kid: string; publicKey: string; fingerprint: string }>;
  /** 私钥保管状态（D7）：加密形态/口令已注入/公私钥配对/告警 */
  privateKeyEncrypted?: boolean;
  passphraseConfigured?: boolean;
  paired?: boolean;
  pairWarning?: string;
  encryptionWarning?: string;
}

/**
 * 工作台（GET /api/dashboard，契约 §3）。
 *
 * 框架键（`users`/`roles`/`audit`/`loginToday` 与 `recentAudit`）由内核保证；
 * 授权域键由本模块的工作台贡献提供，**模块缺席时会缺失**——
 * 页面必须按「业务区块可缺席」渲染（数字兜底 0、列表走空态），不得硬解构。
 */
export interface DashboardResp {
  stats?: {
    // 框架工作台内核提供
    users?: number;
    roles?: number;
    audit?: number;
    loginToday?: number;
    // 授权域 Contributor 贡献
    licenseTotal?: number;
    licenseActive?: number;
    licenseExpired?: number;
    licensePermanent?: number;
    licenseRevoked?: number;
    products?: number;
    customers?: number;
  };
  expiringSoon?: LicenseSummary[];
  /** 授权域贡献的顶层字段（框架工作台按 Contributor 合并） */
  licenseByEdition?: Record<string, number>;
  licenseByProduct?: Record<string, number>;
  licenseExpiringInDays?: number;
  recentLicenses?: LicenseSummary[];
  key?: KeyStatus;
  /** 最近动态（框架内核保证存在） */
  recentAudit?: AuditEntry[];
}

/** 审计条目（GET /api/audit） */
export interface AuditEntry {
  id: string;
  time: Rfc3339;
  username: string;
  action: string;
  detail: string;
  ip: string;
}
