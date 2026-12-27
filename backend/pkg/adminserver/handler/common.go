package handler

import (
	"encoding/json"
	"errors"
	"reflect"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

// CurrentUserUID 读取认证中间件写入的 uid。
func CurrentUserUID(c *gin.Context) (uint, bool) {
	raw, exists := c.Get(middleware.CtxUID)
	if !exists {
		return 0, false
	}
	uid, ok := raw.(uint)
	return uid, ok && uid > 0
}

// CurrentUsername 读取认证中间件写入的 username。
func CurrentUsername(c *gin.Context) string {
	raw, _ := c.Get(middleware.CtxUsername)
	name, _ := raw.(string)
	return name
}

// CurrentClientIP 获取客户端真实 IP。
func CurrentClientIP(c *gin.Context) string {
	return c.ClientIP()
}

// PathID 解析 {id} 路径参数；非正整数按 A0100 拒绝。
func PathID(c *gin.Context) (uint, bool) {
	raw := strings.TrimSpace(c.Param("id"))
	n, err := strconv.ParseUint(raw, 10, 32)
	if err != nil || n == 0 {
		response.FailErr(c, service.ParamErr(service.FieldError{Field: "id", Message: "id 必须为正整数"}))
		return 0, false
	}
	return uint(n), true
}

// BindJSON 绑定并校验 JSON 请求体，失败返回 A0100（带 data.fieldErrors）。
func BindJSON(c *gin.Context, dst any) *errcode.BizError {
	if err := c.ShouldBindJSON(dst); err != nil {
		return badRequest(err)
	}
	return nil
}

// BindQuery 绑定 query 参数，失败同样回 A0100。
func BindQuery(c *gin.Context, dst any) *errcode.BizError {
	if err := c.ShouldBindQuery(dst); err != nil {
		return badRequest(err)
	}
	return nil
}

// badRequest 把绑定/校验错误整理成字段级 A0100。
func badRequest(err error) *errcode.BizError {
	if err == nil {
		return nil
	}
	if items := validationFieldErrors(err); len(items) > 0 {
		return service.ParamErr(items...)
	}

	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) && typeErr.Field != "" {
		return service.ParamErr(service.FieldError{
			Field:   lowerFirst(typeErr.Field),
			Message: "字段类型不匹配",
		})
	}
	return service.ParamErr(service.FieldError{Field: "body", Message: "请求体格式不正确"})
}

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
