package service

import (
	"fmt"

	"kama/backend/pkg/license"
	"license/internal/model/entity"
)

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
	ActKeyEncrypt      = "key.encrypt"
	ActProductCreate   = "product.create"
	ActProductUpdate   = "product.update"
	ActProductStatus   = "product.status"
	ActProductDelete   = "product.delete"
	ActCustomerCreate  = "customer.create"
	ActCustomerUpdate  = "customer.update"
	ActCustomerDelete  = "customer.delete"
)

// signAuditDetail 拼签发审计详情：licenseId/系统/版本/配额/到期/指纹个数/公钥指纹，
// 不含授权原文与私钥。
func signAuditDetail(rec *entity.SysLicense, p *license.Payload) string {
	expires := "永久"
	if p.ExpiresAt != nil {
		expires = p.ExpiresAt.Format("2006-01-02")
	}
	return fmt.Sprintf("签发授权 %s（%s，版本 %s，配额 %v，到期 %s，机器指纹 %d 个，公钥指纹 %s，kid %s，seq %d）",
		rec.LicenseID, rec.System, p.Edition, p.Quotas, expires, len(p.Fingerprints), rec.KeyFingerprint, p.Kid, p.Seq)
}
