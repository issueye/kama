package service

import (
	"context"
	"fmt"
)

import adminsvc "kama/backend/pkg/adminserver/service"

// 审计动作常量（薄桥：字符串事实源在框架 Act* 表，本文件只再导出 BI 域用到的，
// 满足「Act* 集中在 internal/service/audit.go」且不复制字符串）。
const (
	ActLicenseImport    = adminsvc.ActLicenseImport
	ActLicensePublicKey = adminsvc.ActLicensePublicKey
	// 本地吊销清单更新（P3-1）：BI 域自有动作，前端中文名同步 AUDIT_LABEL 与 bi i18n。
	ActLicenseRevokedList = "license.revokedList"
	// 投放令牌生命周期（P1-5）：BI 域自有动作，字符串在此登记，
	// 前端中文名同步 admin-web AUDIT_LABEL 与 bi i18n auditAction。
	ActScreenPublishTokenReset  = "screen.publishTokenReset"
	ActScreenPublishTokenRevoke = "screen.publishTokenRevoke"
	// 含自定义脚本屏的导入/复制审计（P1-6）：只记脚本处数，不记脚本原文。
	// BI 业务三域写审计（P2-4，bi/AGENTS §6 缺口）：只记对象 id/名称/类型，
	// 绝不记口令、SQL、脚本原文与令牌。
	ActScreenCreate     = "screen.create"
	ActScreenUpdate     = "screen.update"
	ActScreenDelete     = "screen.delete"
	ActScreenPublish    = "screen.publish"
	ActScreenOffline    = "screen.offline"
	ActScreenDraft      = "screen.draft"
	ActScreenCopy       = "screen.copy"
	ActScreenImport     = "screen.import"
	ActScreenExport     = "screen.export"
	ActDatasourceCreate = "datasource.create"
	ActDatasourceUpdate = "datasource.update"
	ActDatasourceDelete = "datasource.delete"
	ActDatasourceStatus = "datasource.status"
	ActDatasetCreate    = "dataset.create"
	ActDatasetUpdate    = "dataset.update"
	ActDatasetDelete    = "dataset.delete"
	// 剩余业务域写审计（P3-5，bi/AGENTS §6 缺口关闭）：template/asset/announcement/widget/composite。
	ActTemplateCreate       = "template.create"
	ActTemplateUpdate       = "template.update"
	ActTemplateDelete       = "template.delete"
	ActTemplateSaveFrom     = "template.saveFromScreen"
	ActTemplateCreateScreen = "template.createScreen"
	ActAssetUpload          = "asset.upload"
	ActAssetRename          = "asset.rename"
	ActAssetDelete          = "asset.delete"
	ActAnnouncementCreate   = "announcement.create"
	ActAnnouncementUpdate   = "announcement.update"
	ActAnnouncementStatus   = "announcement.status"
	ActAnnouncementDelete   = "announcement.delete"
	ActWidgetSave           = "widget.save"
	ActWidgetCreate         = "widget.create"
	ActWidgetUpdate         = "widget.update"
	ActWidgetDelete         = "widget.delete"
	ActCompositeCreate      = "composite.create"
	ActCompositeUpdate      = "composite.update"
	ActCompositeDelete      = "composite.delete"

	ActScreenImportWithScript = "screen.importWithScript"
	ActScreenCopyWithScript   = "screen.copyWithScript"
)

// AuditLogger 是框架审计记录器窄接口（*builtin/audit.Repository 实现，受 audit_enabled 门控）。
type AuditLogger = adminsvc.AuditLogger

// auditLog 落审计：失败只记日志，不影响主事务（框架口径）。
var auditLog = adminsvc.AuditLog

type auditOperatorKey struct{}

type auditOperator struct{ username, ip string }

// WithAuditOperator 把操作者注入 context（handler 层调用），service 写操作据此落审计，
// 避免为每个写方法改签名。无操作者时审计 username 为空（系统/测试直调）。
func WithAuditOperator(ctx context.Context, username, ip string) context.Context {
	return context.WithValue(ctx, auditOperatorKey{}, auditOperator{username, ip})
}

// auditWrite 落业务写审计。失败只记日志不回滚主事务（框架口径，决策默认：
// 业务写不因审计故障不可用；信任根类操作另有强审计路径）。
func auditWrite(ctx context.Context, logger AuditLogger, action, format string, args ...any) {
	op, _ := ctx.Value(auditOperatorKey{}).(auditOperator)
	auditLog(ctx, logger, op.username, action, fmt.Sprintf(format, args...), op.ip)
}
