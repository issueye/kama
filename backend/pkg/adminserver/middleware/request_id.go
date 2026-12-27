package middleware

import (
	"strings"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/idd"
	"kama/backend/pkg/response"
)

const (
	HeaderXRequestID = "X-Request-Id"
	HeaderXTraceID   = "X-Trace-Id"
)

// RequestID 从请求头中提取 X-Trace-Id / X-Request-Id，若缺失则生成新 UUID，
// 注入 gin.Context 与响应头中，实现跨服务与控制面全链路追踪。
func RequestID() gin.HandlerFunc {
	return func(c *gin.Context) {
		reqID := strings.TrimSpace(c.GetHeader(HeaderXTraceID))
		if reqID == "" {
			reqID = strings.TrimSpace(c.GetHeader(HeaderXRequestID))
		}
		if reqID == "" {
			reqID = idd.New()
		}

		c.Set(response.KeyRequestID, reqID)
		c.Header(HeaderXRequestID, reqID)
		c.Header(HeaderXTraceID, reqID)
		c.Next()
	}
}
