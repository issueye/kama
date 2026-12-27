package middleware

import (
	"fmt"
	"net/http"
	"runtime/debug"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/logx"
	"kama/backend/pkg/response"
)

// Recover 捕获 panic 并转换为统一响应包（500 + B0100），同时记录堆栈。
func Recover() gin.HandlerFunc {
	return func(c *gin.Context) {
		defer func() {
			if r := recover(); r != nil {
				stack := string(debug.Stack())
				logx.L().Error("HTTP 请求发生 Panic",
					"error", fmt.Sprint(r),
					"path", c.Request.URL.Path,
					"method", c.Request.Method,
					"stack", stack,
					"traceId", c.GetString(response.KeyRequestID),
				)
				c.AbortWithStatusJSON(http.StatusInternalServerError, response.Body{
					Code:    errcode.B0100.Code,
					Message: errcode.B0100.Msg,
					TraceID: c.GetString(response.KeyRequestID),
				})
			}
		}()
		c.Next()
	}
}
