// Package handler 只承担 HTTP 语义：绑定 → 校验 → 调 service → 写统一响应包。
// 这里不写业务规则、不碰 GORM；当前登录者从 gin.Context 取出后作为参数显式传给 service。
package handler

import (
	"reflect"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
	"license/internal/service"
)

// currentUsername 读取认证中间件写入的当前用户名（框架 adminserver 的上下文键）。
func currentUsername(c *gin.Context) string {
	raw, _ := c.Get(middleware.CtxUsername)
	name, _ := raw.(string)
	return name
}

func currentClientIP(c *gin.Context) string { return c.ClientIP() }

// pathID 解析 {id} 路径参数；空白按 A0100 拒绝。
func pathID(c *gin.Context) (string, bool) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.FailErr(c, service.ParamErr(service.FieldError{Field: "id", Message: "id 不能为空"}))
		return "", false
	}
	return id, true
}

// pathUintID 解析 {id} 路径参数为正整数主键（产品 / 客户等 uint 主键实体）；非正整数按 A0100 拒绝。
func pathUintID(c *gin.Context) (uint, bool) {
	n, err := strconv.ParseUint(strings.TrimSpace(c.Param("id")), 10, 64)
	if err != nil || n == 0 {
		response.FailErr(c, service.ParamErr(service.FieldError{Field: "id", Message: "id 必须为正整数"}))
		return 0, false
	}
	return uint(n), true
}

// bindJSON 绑定并校验 JSON 请求体，失败返回 A0100（带 data.fieldErrors）。
func bindJSON(c *gin.Context, dst any) *errcode.BizError {
	if err := c.ShouldBindJSON(dst); err != nil {
		return badRequest(err)
	}
	return nil
}

// bindQuery 绑定 query 参数，失败同样回 A0100。
func bindQuery(c *gin.Context, dst any) *errcode.BizError {
	if err := c.ShouldBindQuery(dst); err != nil {
		return badRequest(err)
	}
	return nil
}

// badRequest 把绑定/校验错误整理成字段级 A0100。
// message 面向用户，绝不把 validator 的原始英文串透出。
func badRequest(err error) *errcode.BizError {
	if err == nil {
		return nil
	}
	if items := validationFieldErrors(err); len(items) > 0 {
		return service.ParamErr(items...)
	}
	return service.ParamErr(service.FieldError{Field: "body", Message: "请求体格式不正确"})
}

// fieldErrorish 是 validator.FieldError 的最小子集（鸭子类型，避免直接 import validator）。
type fieldErrorish interface {
	Field() string
	Tag() string
}

func validationFieldErrors(err error) []service.FieldError {
	value := reflect.ValueOf(err)
	if !value.IsValid() || value.Kind() != reflect.Slice {
		return nil
	}

	out := make([]service.FieldError, 0, value.Len())
	for i := 0; i < value.Len(); i++ {
		item, ok := value.Index(i).Interface().(fieldErrorish)
		if !ok {
			continue
		}
		out = append(out, service.FieldError{
			Field:   lowerFirst(item.Field()),
			Message: messageForTag(item.Tag()),
		})
	}
	return out
}

func messageForTag(tag string) string {
	switch tag {
	case "required":
		return "不能为空"
	case "oneof":
		return "取值不在允许范围内"
	case "min":
		return "长度或取值不足"
	case "max":
		return "长度或取值超限"
	case "gte":
		return "取值过小"
	case "lte":
		return "取值过大"
	case "email":
		return "邮箱格式不正确"
	default:
		return "校验失败"
	}
}

// lowerFirst 把 Go 字段名转成 JSON 里的 lowerCamelCase。
func lowerFirst(s string) string {
	if i := strings.LastIndexByte(s, '.'); i >= 0 {
		s = s[i+1:]
	}
	if s == "" {
		return s
	}
	r := []rune(s)
	if r[0] >= 'A' && r[0] <= 'Z' {
		r[0] += 'a' - 'A'
	}
	return string(r)
}
