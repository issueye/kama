package service

import adminsvc "kama/backend/pkg/adminserver/service"

// 审计动作常量（薄桥：字符串事实源在框架 Act* 表，本文件只再导出 BI 域用到的，
// 满足「Act* 集中在 internal/service/audit.go」且不复制字符串）。
const (
	ActLicenseImport    = adminsvc.ActLicenseImport
	ActLicensePublicKey = adminsvc.ActLicensePublicKey
	// 投放令牌生命周期（P1-5）：BI 域自有动作，字符串在此登记，
	// 前端中文名同步 admin-web AUDIT_LABEL 与 bi i18n auditAction。
	ActScreenPublishTokenReset  = "screen.publishTokenReset"
	ActScreenPublishTokenRevoke = "screen.publishTokenRevoke"
	// 含自定义脚本屏的导入/复制审计（P1-6）：只记脚本处数，不记脚本原文。
	ActScreenImportWithScript = "screen.importWithScript"
	ActScreenCopyWithScript   = "screen.copyWithScript"
)

// AuditLogger 是框架审计记录器窄接口（*builtin/audit.Repository 实现，受 audit_enabled 门控）。
type AuditLogger = adminsvc.AuditLogger

// auditLog 落审计：失败只记日志，不影响主事务（框架口径）。
var auditLog = adminsvc.AuditLog
