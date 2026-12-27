// Package errcode 定义 aluka cloud 各服务共用的业务错误码与业务错误类型。
//
// 码表约定：A 系列 = 认证/权限/参数，B 系列 = 服务端错误；本包只收编跨服务
// 通用码，各服务领域专属码（如公告、初始化向导、授权签发、数据源）在工程内
// 自行以 errcode.Code 定义（通常集中在 internal/bizcode），避免同码不同义。
package errcode

import "fmt"

// Code 是一个业务错误码的静态定义：HTTP 状态、5 位业务码、默认消息。
type Code struct {
	HTTP int
	Code string
	Msg  string
}

// 跨服务通用业务码集合。
var (
	OK = Code{HTTP: 200, Code: "00000", Msg: "ok"}

	A0100 = Code{HTTP: 400, Code: "A0100", Msg: "请求参数错误（校验失败）"}
	A0211 = Code{HTTP: 400, Code: "A0211", Msg: "令牌无效或已过期"}
	A0212 = Code{HTTP: 400, Code: "A0212", Msg: "访问令牌已过期"}
	A0411 = Code{HTTP: 400, Code: "A0411", Msg: "原密码错误"}
	A0200 = Code{HTTP: 401, Code: "A0200", Msg: "未登录或缺少令牌"}
	A0210 = Code{HTTP: 401, Code: "A0210", Msg: "账号或密码错误"}
	A0213 = Code{HTTP: 401, Code: "A0213", Msg: "账号已被禁用"}
	A0220 = Code{HTTP: 401, Code: "A0220", Msg: "开放接口令牌缺失或不正确"}
	A0214 = Code{HTTP: 429, Code: "A0214", Msg: "失败次数过多，请稍后再试"}
	A0300 = Code{HTTP: 403, Code: "A0300", Msg: "访问未授权"}
	A0301 = Code{HTTP: 403, Code: "A0301", Msg: "没有该操作权限"}
	A0400 = Code{HTTP: 404, Code: "A0400", Msg: "资源不存在"}
	A0405 = Code{HTTP: 405, Code: "A0405", Msg: "请求方法不被允许"}
	A0420 = Code{HTTP: 409, Code: "A0420", Msg: "用户名已存在"}
	A0421 = Code{HTTP: 409, Code: "A0421", Msg: "不允许删除该用户（内置账号或本人）"}
	A0422 = Code{HTTP: 409, Code: "A0422", Msg: "不允许修改或删除内置角色"}
	A0430 = Code{HTTP: 409, Code: "A0430", Msg: "存在子权限节点，无法删除"}
	A0431 = Code{HTTP: 409, Code: "A0431", Msg: "角色已分配用户，无法删除"}
	A0440 = Code{HTTP: 409, Code: "A0440", Msg: "权限编码已存在"}
	A0450 = Code{HTTP: 429, Code: "A0450", Msg: "请求过于频繁，请稍后重试"}

	B0100 = Code{HTTP: 500, Code: "B0100", Msg: "系统内部错误"}
	B0520 = Code{HTTP: 403, Code: "B0520", Msg: "未激活授权，请先在系统设置中导入授权文件"}
	B0530 = Code{HTTP: 409, Code: "B0530", Msg: "系统已完成初始化，禁止重复初始化"}
	B0531 = Code{HTTP: 409, Code: "B0531", Msg: "系统尚未初始化，请先完成初始化向导"}
	B0532 = Code{HTTP: 409, Code: "B0532", Msg: "尚未配置数据库，请先配置数据库"}
	B0533 = Code{HTTP: 409, Code: "B0533", Msg: "系统已完成初始化，禁止修改数据库配置"}
	B0540 = Code{HTTP: 404, Code: "B0540", Msg: "配置不存在"}
	B0541 = Code{HTTP: 409, Code: "B0541", Msg: "同名配置已存在"}
	B0542 = Code{HTTP: 404, Code: "B0542", Msg: "服务不存在"}
	B0543 = Code{HTTP: 404, Code: "B0543", Msg: "服务实例不存在"}
)

// BizError 是 service 层唯一允许向上抛出的错误类型；handler 只需交给 response.FailErr。
type BizError struct {
	Code  Code
	Msg   string
	Data  any
	Cause error
}

func (e *BizError) Error() string {
	if e == nil {
		return ""
	}
	if e.Cause != nil {
		return fmt.Sprintf("[%s] %s: %v", e.Code.Code, e.Msg, e.Cause)
	}
	return fmt.Sprintf("[%s] %s", e.Code.Code, e.Msg)
}

func (e *BizError) Unwrap() error { return e.Cause }

// Status 返回该错误应使用的 HTTP 状态码。
func (e *BizError) Status() int {
	if e == nil || e.Code.HTTP == 0 {
		return B0100.HTTP
	}
	return e.Code.HTTP
}

type Option func(*BizError)

func WithMsg(msg string) Option { return func(e *BizError) { e.Msg = msg } }
func WithData(data any) Option  { return func(e *BizError) { e.Data = data } }
func WithCause(cause error) Option {
	return func(e *BizError) { e.Cause = cause }
}

// New 以 c 的默认消息构造业务错误，opts 可逐项覆盖。
func New(c Code, opts ...Option) *BizError {
	e := &BizError{Code: c, Msg: c.Msg}
	for _, opt := range opts {
		opt(e)
	}
	return e
}

// With 是 New 的便捷形式：自定义消息与随错误下发的数据。
func With(c Code, msg string, data any) *BizError {
	return New(c, WithMsg(msg), WithData(data))
}
