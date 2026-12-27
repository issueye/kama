package middleware

import (
	"net"
	"strings"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

// HostGuard 校验请求 Host 是否在白名单内（防 DNS rebinding：恶意站点把域名解析到
// 127.0.0.1 后跨源打本地服务，Host 头仍是攻击者域名）。allowed 为空时不校验；
// 比对按主机名（忽略端口、大小写不敏感）。
func HostGuard(allowed []string) gin.HandlerFunc {
	set := make(map[string]bool, len(allowed))
	for _, h := range allowed {
		if h = strings.ToLower(strings.TrimSpace(h)); h != "" {
			set[h] = true
		}
	}
	return func(c *gin.Context) {
		if len(set) == 0 {
			c.Next()
			return
		}
		host := c.Request.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		if !set[strings.ToLower(strings.Trim(host, "[]"))] {
			response.Fail(c, errcode.A0301, errcode.WithMsg("Host 不在允许列表"))
			c.Abort()
			return
		}
		c.Next()
	}
}
