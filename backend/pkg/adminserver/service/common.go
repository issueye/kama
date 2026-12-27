package service

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/logx"
)

// 审计动作常量。新增动作只加常量；前端 AUDIT_LABEL 字典同步补一条中文名。
const (
	ActLogin            = "login"
	ActLoginFailed      = "login.failed"
	ActLogout           = "logout"
	ActPasswordChange   = "password.change"
	ActProfileUpdate    = "profile.update"
	ActSettingUpdate    = "setting.update"
	ActUserCreate       = "user.create"
	ActUserUpdate       = "user.update"
	ActUserDelete       = "user.delete"
	ActUserStatus       = "user.status"
	ActUserResetPwd     = "user.resetPwd"
	ActUserAssignRole   = "user.assignRole"
	ActRoleCreate       = "role.create"
	ActRoleUpdate       = "role.update"
	ActRoleDelete       = "role.delete"
	ActRoleGrant        = "role.grant"
	ActPermissionCreate = "permission.create"
	ActPermissionUpdate = "permission.update"
	ActPermissionDelete = "permission.delete"
	ActSetupInit        = "setup.init"
	ActLicenseImport    = "license.import"
	ActLicensePublicKey = "license.publicKeyUpdate"
)

// PermWildcard 超级管理员权限通配符
const PermWildcard = "*"

// FieldError 是一条字段级校验失败。
type FieldError struct {
	Field   string
	Message string
}

// FieldErrorsData 是 A0100 响应 data 的固定形状。
type FieldErrorsData struct {
	FieldErrors map[string]string `json:"fieldErrors"`
}

// ParamErr 把字段级错误组装成 A0100：message 用第一条原因，前端可直接 toast。
func ParamErr(items ...FieldError) *errcode.BizError {
	fields := make(map[string]string, len(items))
	for _, item := range items {
		fields[item.Field] = item.Message
	}
	msg := errcode.A0100.Msg
	if len(items) > 0 {
		msg = items[0].Message
	}
	return errcode.With(errcode.A0100, msg, FieldErrorsData{FieldErrors: fields})
}

// NotFoundErr 统一"资源不存在"的业务错误出口。
func NotFoundErr(resource string, id uint) *errcode.BizError {
	return errcode.New(errcode.A0400, errcode.WithMsg(fmt.Sprintf("%s不存在（id=%d）", resource, id)))
}

// Unexpected 把非业务错误包成 B0100：原始错误只进 Cause 与日志，不进响应体。
func Unexpected(err error) *errcode.BizError {
	if biz := AsBizError(err); biz != nil {
		return biz
	}
	return errcode.New(errcode.B0100, errcode.WithCause(err))
}

// AsBizError 让已产出的 *BizError 原样上行；非业务错误返回 nil。
func AsBizError(err error) *errcode.BizError {
	var biz *errcode.BizError
	if errors.As(err, &biz) {
		return biz
	}
	return nil
}

// CheckNotFoundErr 把仓库层哨兵翻译成业务码；hit=true 表示该错误已被处理。
func CheckNotFoundErr(err error, resource string, id uint) (*errcode.BizError, bool) {
	if !errors.Is(err, repository.ErrNotFound) {
		return nil, false
	}
	return NotFoundErr(resource, id), true
}

const minPasswordLen = 8

// PasswordWeakness 校验口令强度（兼容基础校验：≥8 位且同时含大写、小写与数字）。
func PasswordWeakness(plain string) string {
	return PasswordWeaknessWithPolicy(plain, false)
}

// PasswordWeaknessWithPolicy 策略化校验口令强度：
// 当 strict == true 时，要求 ≥8 位且必须同时包含大写字母、小写字母、数字与特殊字符；
// 当 strict == false 时，保留标准基础校验（≥8 位且含大写、小写与数字）。
func PasswordWeaknessWithPolicy(plain string, strict bool) string {
	if plain == "" {
		return "口令不能为空"
	}
	if len([]rune(plain)) < minPasswordLen {
		return fmt.Sprintf("口令长度至少 %d 位", minPasswordLen)
	}
	var upper, lower, digit, special bool
	for _, r := range plain {
		switch {
		case r >= 'A' && r <= 'Z':
			upper = true
		case r >= 'a' && r <= 'z':
			lower = true
		case r >= '0' && r <= '9':
			digit = true
		case strings.ContainsRune("~!@#$%^&*()_+-=[]{}|;':\",./<>?`\\", r):
			special = true
		}
	}
	if strict {
		if !upper || !lower || !digit || !special {
			return "严格策略下口令必须同时包含大写字母、小写字母、数字与特殊字符"
		}
		return ""
	}
	if !upper || !lower || !digit {
		return "口令必须同时包含大写字母、小写字母与数字"
	}
	return ""
}

// UserNotEnabled 返回"账号存在但被禁用"的业务错误，可用时返回 nil。
func UserNotEnabled(user *entity.SysUser) *errcode.BizError {
	if user != nil && user.Status != entity.StatusEnabled {
		return errcode.New(errcode.A0213)
	}
	return nil
}

// NormalizeUsername 校验用户名：2-32 位字母/数字/_.-，返回修正后的值。
func NormalizeUsername(raw string) (string, *FieldError) {
	name := strings.TrimSpace(raw)
	if len(name) < 2 || len(name) > 32 {
		return "", &FieldError{Field: "username", Message: "用户名须为 2-32 位字母/数字/_.-"}
	}
	for _, c := range name {
		ok := c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' ||
			c == '_' || c == '.' || c == '-'
		if !ok {
			return "", &FieldError{Field: "username", Message: "用户名只允许字母、数字与 _ . -"}
		}
	}
	return name, nil
}

// AuditLogger 审计记录器接口
type AuditLogger interface {
	Append(ctx context.Context, username, action, detail, ip string) error
}

// AuditLog 记录审计日志：失败只记日志，不影响主事务
func AuditLog(ctx context.Context, logger AuditLogger, username, action, detail, ip string) {
	if logger == nil {
		return
	}
	if err := logger.Append(ctx, username, action, detail, ip); err != nil {
		logx.L().Warn("写入审计失败", "action", action, "error", err)
	}
}
