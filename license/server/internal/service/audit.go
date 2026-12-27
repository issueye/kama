package service

// 业务审计动作常量（授权签发域）。新增动作只加常量；前端 AUDIT_LABEL 同步补中文名。
//
// 框架域动作（登录/用户/角色/SSO/初始化）已随通用能力下沉到 adminserver 内置模块，
// 这里只保留授权管理系统业务写审计时使用的动作码。码表见 docs/02-api-contract.md §10。
const (
	ActLicenseSign     = "license.sign"
	ActLicenseDownload = "license.download"
	ActLicenseDelete   = "license.delete"
	ActLicenseRevoke   = "license.revoke"
	ActLicenseRestore  = "license.restore"
	ActKeyRotate       = "key.rotate"
	ActProductCreate   = "product.create"
	ActProductUpdate   = "product.update"
	ActProductStatus   = "product.status"
	ActProductDelete   = "product.delete"
	ActCustomerCreate  = "customer.create"
	ActCustomerUpdate  = "customer.update"
	ActCustomerDelete  = "customer.delete"
)
