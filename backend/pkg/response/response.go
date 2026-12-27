// Package response 输出 aluka cloud 统一响应包 {code, message, data, traceId}。
package response

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/idd"
	"kama/backend/pkg/logx"
)

// KeyRequestID 是 request-id 中间件写入 gin.Context 的 key，同时充当响应的 traceId。
const KeyRequestID = "request_id"

// Body 即统一响应包；前端以 code != "00000" 判定业务失败。
type Body struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data"`
	TraceID string `json:"traceId"`
}

// OK 返回 200。
func OK(c *gin.Context, data any) {
	write(c, http.StatusOK, errcode.OK.Code, errcode.OK.Msg, data)
}

// Created 返回 201。
func Created(c *gin.Context, data any) {
	write(c, http.StatusCreated, errcode.OK.Code, errcode.OK.Msg, data)
}

// Fail 按静态错误码返回失败响应，opts 可覆盖消息与附带数据。
func Fail(c *gin.Context, code errcode.Code, opts ...errcode.Option) {
	e := errcode.New(code, opts...)
	write(c, e.Status(), e.Code.Code, e.Msg, e.Data)
}

// FailErr 把 error 转成统一响应：*errcode.BizError 原样输出，未知错误一律 B0100 且不泄漏细节。
func FailErr(c *gin.Context, err error) {
	var e *errcode.BizError
	if errors.As(err, &e) {
		write(c, e.Status(), e.Code.Code, e.Msg, e.Data)
		return
	}
	logx.L().Error("未处理错误",
		"request_id", traceID(c),
		"method", c.Request.Method,
		"path", c.Request.URL.Path,
		"error", err,
	)
	write(c, errcode.B0100.HTTP, errcode.B0100.Code, errcode.B0100.Msg, nil)
}

func write(c *gin.Context, status int, code, msg string, data any) {
	tid := traceID(c)
	c.Header("X-Request-Id", tid)
	c.JSON(status, Body{Code: code, Message: msg, Data: data, TraceID: tid})
}

func traceID(c *gin.Context) string {
	if tid := c.GetString(KeyRequestID); tid != "" {
		return tid
	}
	return idd.New()
}
