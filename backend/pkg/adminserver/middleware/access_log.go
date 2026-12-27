package middleware

import (
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/logx"
	"kama/backend/pkg/response"
)

// AccessLog 记录结构化 HTTP 请求日志（请求耗时、状态码、IP 与链路 ID）。
func AccessLog() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		path := c.Request.URL.Path
		rawQuery := c.Request.URL.RawQuery

		c.Next()

		latency := time.Since(start)
		status := c.Writer.Status()

		if rawQuery != "" {
			path = path + "?" + sanitizeAccessLogQuery(rawQuery)
		}

		logx.L().Info("HTTP 请求",
			"status", status,
			"method", c.Request.Method,
			"path", path,
			"ip", c.ClientIP(),
			"latencyMs", latency.Milliseconds(),
			"traceId", c.GetString(response.KeyRequestID),
		)
	}
}

func sanitizeAccessLogQuery(raw string) string {
	values, err := url.ParseQuery(raw)
	if err != nil {
		return redactMalformedAccessLogQuery(raw)
	}
	changed := false
	for key := range values {
		if isSensitiveAccessLogKey(key) {
			values.Set(key, "REDACTED")
			changed = true
		}
	}
	if !changed {
		return raw
	}
	return values.Encode()
}

func isSensitiveAccessLogKey(key string) bool {
	switch strings.ToLower(strings.TrimSpace(key)) {
	case "token", "access_token", "agent_token":
		return true
	default:
		return false
	}
}

func redactMalformedAccessLogQuery(raw string) string {
	parts := strings.Split(raw, "&")
	for i, part := range parts {
		eq := strings.IndexByte(part, '=')
		if eq < 0 || !isSensitiveAccessLogKey(part[:eq]) {
			continue
		}
		parts[i] = part[:eq+1] + "[REDACTED]"
	}
	return strings.Join(parts, "&")
}
