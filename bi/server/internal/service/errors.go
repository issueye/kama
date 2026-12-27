// 本文件把框架的通用错误与口令助手以 BI 既有名字再导出：
// 业务代码与用例沿用 service.ParamErr / unexpected 等写法，实现只有一份
// （框架 backend/pkg/adminserver/service），不重复造第二套 A0100 形状。
package service

import (
	adminsvc "kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
)

type (
	// FieldError 是一条字段级校验失败。
	FieldError = adminsvc.FieldError
	// FieldErrorsData 是 A0100 响应 data 的固定形状。
	FieldErrorsData = adminsvc.FieldErrorsData
)

// PermWildcard 超管权限集合的哨兵值：命中即放行（框架权限中间件同源）。
const PermWildcard = adminsvc.PermWildcard

// ParamErr 把字段级错误组装成 A0100。
var ParamErr = adminsvc.ParamErr

// NotFoundErr 统一「资源不存在」的出口。
var NotFoundErr = adminsvc.NotFoundErr

// asBizError 让 pkg 层已产出的 *BizError（如 tokenx 的哨兵）原样上行；非业务错误返回 nil。
func asBizError(err error) *errcode.BizError { return adminsvc.AsBizError(err) }

// unexpected 把非业务错误收敛为 B0100。
func unexpected(err error) *errcode.BizError { return adminsvc.Unexpected(err) }

// notFoundErr 判定 err 是否为仓储层的 ErrNotFound，并翻译成 B0404。
func notFoundErr(err error, resource string, id uint) (*errcode.BizError, bool) {
	return adminsvc.CheckNotFoundErr(err, resource, id)
}

// passwordWeakness 校验口令强度：≥8 位且同时含大写、小写与数字；合规返回空串。
func passwordWeakness(plain string) string { return adminsvc.PasswordWeakness(plain) }
