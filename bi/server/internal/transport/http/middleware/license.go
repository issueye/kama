// Package middleware 提供 License 门禁中间件。
package middleware

import (
	"strings"

	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/quota"
	"kama/backend/pkg/response"
)

// LicenseWhitelist 定义不需要授权即可访问的路径前缀（全路径匹配）。
// 设置页和授权管理端点是白名单——用户必须在无授权时也能进入设置页导入授权。
// /api/publish/ 是投放免登录通道（DOC-04 §3.19）：未授权/宽限期内投放页可打开；
// 授权过期且超过宽限期后投放同步收紧（决策 D8=C，见 License 中间件特判）。
// 精确到该前缀，绝不能放开 /api/screens/（否则全部大屏写接口都会绕过授权门禁）。
var LicenseWhitelist = []string{
	"/api/auth/",
	"/api/settings/public",
	"/api/license",
	"/api/settings",
	"/api/publish/",
	// 初始化向导：全新实例尚未持有授权，必须能走完 /setup 四步，否则永远进不了配置界面。
	"/api/setup/",
	// 特性开关：登录后前端读取功能开关；无授权时读不到会让开关静默回落默认值。
	"/api/features",
	// 用户外观偏好：无授权时外壳仍会同步个人偏好，放行可避免每个页面刷一条 403 噪音。
	"/api/preferences",
}

// License 是授权门禁中间件：无有效授权时拦截所有非白名单请求。
// 依赖 LicenseService 必须已注入到 gin.Context 或全局可用。
func License(svc *service.LicenseService) gin.HandlerFunc {
	return func(c *gin.Context) {
		path := c.Request.URL.Path

		// 投放通道宽限后同步收紧（决策 D8=C）：授权已过期且超过宽限期时
		// 免登录投放同样 403 + 续期引导；未导入授权/宽限期内维持白名单放行
		// （未授权环境投放页可打开的既有口径不变）。
		if strings.HasPrefix(path, "/api/publish/") {
			if status, err := svc.GetStatus(c.Request.Context()); err == nil && status != nil &&
				status.Expired && !status.Valid {
				response.Fail(c, errcode.B0520, errcode.WithMsg(status.Message))
				c.Abort()
				return
			}
			c.Next()
			return
		}

		// 白名单放行
		for _, prefix := range LicenseWhitelist {
			if strings.HasPrefix(path, prefix) {
				c.Next()
				return
			}
		}

		// 检查授权状态（宽限期内 Valid=true 放行；宽限后回续期引导文案）
		status, err := svc.GetStatus(c.Request.Context())
		if err != nil || status == nil || !status.Valid {
			msg := "未激活授权，请先在系统设置中导入授权文件"
			if status != nil && status.Expired && status.Message != "" {
				msg = status.Message
			}
			response.Fail(c, errcode.B0520, errcode.WithMsg(msg))
			c.Abort()
			return
		}

		// 把生效配额与功能键挂到请求上下文：列表接口据此裁剪展示条数（quota.ClipPage），
		// 业务判定点据此执行剩余配额与功能键（service/entitlement.go）。
		// 授权状态这里已经取到，不额外查一次。白名单路径（投放免登录通道、授权与设置接口）
		// 在前面已 return，因此不受裁剪、也不执行功能判定（投放取数不因版本功能被掐断）。
		// 影子回滚模式下 enforcement=false，判定点整体放行，恢复旧行为。
		ctx := quota.WithLimits(c.Request.Context(), quota.Limits(status.Quotas))
		ctx = quota.WithFeatures(ctx, status.Features)
		ctx = quota.WithEnforcement(ctx, !svc.QuotaShadow())
		c.Request = c.Request.WithContext(ctx)

		c.Next()
	}
}
