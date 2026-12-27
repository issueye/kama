package middleware

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/config"
)

// CORS 跨域配置：allowAll 仅用于不带凭据的公共 API；Cookie/SSO 必须配置精确 Origin 白名单。
func CORS(cfg config.Cors) gin.HandlerFunc {
	origins := make(map[string]struct{}, len(cfg.Origins))
	for _, o := range cfg.Origins {
		origins[strings.TrimSpace(o)] = struct{}{}
	}
	return func(c *gin.Context) {
		origin := c.GetHeader("Origin")
		if origin == "" {
			c.Next()
			return
		}
		allowed := false
		if cfg.AllowAll {
			c.Header("Access-Control-Allow-Origin", "*")
			allowed = true
		} else if _, ok := origins[origin]; ok {
			c.Header("Access-Control-Allow-Origin", origin)
			c.Header("Access-Control-Allow-Credentials", "true")
			allowed = true
		}
		if !allowed {
			if c.Request.Method == http.MethodOptions {
				c.AbortWithStatus(http.StatusForbidden)
				return
			}
			c.Next()
			return
		}
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-Id, X-Trace-Id")
		c.Header("Access-Control-Expose-Headers", "X-Request-Id, X-Trace-Id, X-Ops-Agent-Proxy")

		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}
