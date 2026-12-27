package http

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"

	"bi/internal/handler"
	"kama/backend/pkg/adminserver"
)

// RegisterAnnouncementRoutes 在 /api 组下注册公告管理接口（DOC-04 §3.16 #79~#84）。
func RegisterAnnouncementRoutes(_, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	annH := do.MustInvoke[*handler.AnnouncementHandler](i)

	anns := protected.Group("/announcements")
	anns.GET("", perm("bi:announce:list"), annH.List)                      // #79
	anns.POST("", perm("bi:announce:create"), annH.Create)                 // #80
	anns.PUT("/:id", perm("bi:announce:update"), annH.Update)              // #81
	anns.PUT("/:id/status", perm("bi:announce:update"), annH.UpdateStatus) // #82
	anns.DELETE("/:id", perm("bi:announce:delete"), annH.Delete)           // #83
	// #84 投放页轮询：登录即可（所有能看大屏的账号都应能取到公告）。
	anns.GET("/active", annH.Active)
}
