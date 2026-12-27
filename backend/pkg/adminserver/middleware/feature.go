package middleware

import (
	"fmt"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

// FeatureChecker 抽象特性检查器接口
type FeatureChecker interface {
	IsEnabled(name string) bool
}

// RequireFeature 路由级特性守卫中间件
// 当特性关闭时拦截请求并返回统一业务错误（A0300 未授权/未启用）
func RequireFeature(checker FeatureChecker, featureName string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if checker != nil && !checker.IsEnabled(featureName) {
			response.Fail(c, errcode.A0300, errcode.WithMsg(fmt.Sprintf("功能特性 [%s] 未开启", featureName)))
			c.Abort()
			return
		}
		c.Next()
	}
}
