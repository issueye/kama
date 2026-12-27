// Package service 承载业务规则与事务边界：不 import gin，也不感知 gorm。
// 当前登录者由 handler 从 gin.Context 取出后作为显式参数传进来。
package service

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/logx"
	"license/internal/repository"
)

// 契约约定的时间格式与通用校验正则。
const (
	timeRFC3339 = time.RFC3339
)

var (
	// emailRe 只做结构校验（local@domain），不保证邮箱真实存在。
	emailRe = regexp.MustCompile(`^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$`)
	// identifierRe 与共享内核 validate.go 同口径：产品编码 / 版本 / 配额键 / 功能键的合法形态。
	identifierRe = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_-]*$`)
	// fingerprintRe 机器指纹：32 位十六进制。
	fingerprintRe = regexp.MustCompile(`^[0-9a-fA-F]{32}$`)
)

// FieldError 是一条字段级校验失败。用切片而不是 map，是为了让 A0100 的 message
// 取"第一条原因"时顺序确定（map 遍历顺序随机，会让同样的错误每次提示不同字段）。
type FieldError struct {
	Field   string
	Message string
}

// FieldErrorsData 是 A0100 响应 data 的固定形状（表单接口回填 data.fieldErrors）。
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

// unexpected 把非业务错误包成 B0100：原始错误只进 Cause 与日志，不进响应体。
func unexpected(err error) *errcode.BizError {
	if biz := asBizError(err); biz != nil {
		return biz
	}
	return errcode.New(errcode.B0100, errcode.WithCause(err))
}

// asBizError 让 pkg 层已产出的 *BizError（如 tokenx 的哨兵）原样上行；非业务错误返回 nil。
func asBizError(err error) *errcode.BizError {
	var biz *errcode.BizError
	if errors.As(err, &biz) {
		return biz
	}
	return nil
}

// notFound 统一"资源不存在"的出口。
func notFound(resource string) *errcode.BizError {
	return errcode.New(errcode.A0400, errcode.WithMsg(resource+"不存在"))
}

// notFoundErr 把仓库层哨兵翻译成业务码；hit=true 表示这条错误已处理。
func notFoundErr(err error, resource string) (*errcode.BizError, bool) {
	if !errors.Is(err, repository.ErrNotFound) {
		return nil, false
	}
	return notFound(resource), true
}

// AuditLogger 是业务层写审计的窄接口。
//
// 业务服务只依赖这个接口，不依赖具体的审计仓储实现：由模块装配把它桥接到
// adminserver 内置审计表（sys_audit）。
type AuditLogger interface {
	Append(ctx context.Context, username, action, detail, ip string) error
}

// auditLog 审计写入的便捷出口：失败只记日志，不影响主流程。
func auditLog(ctx context.Context, audit AuditLogger, username, action, detail, ip string) {
	if audit == nil {
		return
	}
	if err := audit.Append(ctx, username, action, detail, ip); err != nil {
		logx.L().Warn("写入审计失败", "action", action, "error", err)
	}
}

// trimNonEmpty 去掉切片里的空白项并逐项 Trim（指纹列表等）。
func trimNonEmpty(in []string) []string {
	out := make([]string, 0, len(in))
	for _, s := range in {
		if v := strings.TrimSpace(s); v != "" {
			out = append(out, v)
		}
	}
	return out
}
