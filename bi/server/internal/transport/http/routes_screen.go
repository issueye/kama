package http

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"

	"bi/internal/handler"
	"kama/backend/pkg/adminserver"
)

// RegisterScreenRoutes 在 /api 组下注册 /screens/*（DOC-04 §3.1 #41~#52）与简介图静态访问。
//
// 路径参数一律命名 :id：gin 的基数树要求同一层级上的通配段同名，否则启动即 panic。
// 因此 #52 的 /screens/:id/view 复用同一个名字，值可以是数字主键，也可以是投放 code，
// 由 service.ScreenService 自行判别（DOC-04 §3.7 的投放链接就是 code 直链）。
//
// 注册顺序上 /screens/categories 这类静态段与 /screens/:id 并存，gin 会按优先级重排，
// 静态段先匹配，不会被参数段吞掉。
func RegisterScreenRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	scH := do.MustInvoke[*handler.ScreenHandler](i)
	pubH := do.MustInvoke[*handler.PublicHandler](i)

	screens := protected.Group("/screens")
	screens.GET("", perm("bi:screen:list"), scH.List)                       // #41
	screens.POST("", perm("bi:screen:create"), scH.Create)                  // #42
	screens.GET("/categories", perm("bi:screen:list"), scH.Categories)      // 类别下拉
	screens.GET("/:id", perm("bi:screen:view"), scH.Detail)                 // #43
	screens.PUT("/:id", perm("bi:screen:update"), scH.Update)               // #44
	screens.DELETE("/:id", perm("bi:screen:delete"), scH.Delete)            // #45
	screens.POST("/:id/copy", perm("bi:screen:create"), scH.Copy)           // #46
	screens.PUT("/:id/status", perm("bi:screen:publish"), scH.ChangeStatus) // #47
	// #108/#109 投放令牌重置/撤销：与发布同权（bi:screen:publish），落审计。
	screens.POST("/:id/publish-token/reset", perm("bi:screen:publish"), scH.ResetPublishToken)
	screens.POST("/:id/publish-token/revoke", perm("bi:screen:publish"), scH.RevokePublishToken)
	screens.GET("/:id/export", perm("bi:screen:view"), scH.Export)           // #55 大屏导出
	screens.POST("/import", perm("bi:screen:create"), scH.Import)            // #56 大屏导入
	screens.PUT("/:id/widgets", perm("bi:screen:design"), scH.SaveWidgets)   // #48
	screens.POST("/:id/widgets", perm("bi:screen:design"), scH.CreateWidget) // #49
	screens.PUT("/:id/widgets/:widgetId", perm("bi:screen:design"), scH.UpdateWidget)
	screens.DELETE("/:id/widgets/:widgetId", perm("bi:screen:design"), scH.DeleteWidget)
	screens.GET("/:id/widgets", perm("bi:screen:view"), scH.ListWidgets)

	// #53 上传简介图（multipart）：写操作，权限沿用 bi:screen:update。
	screens.POST("/:id/thumb", perm("bi:screen:update"), scH.UploadThumb)

	// #54 简介图静态访问：免鉴权。`<img>` 直连无法携带 Bearer，
	// :name 经 filestore 的 UUID+扩展名白名单校验，无穿越与任意读取风险。
	public.GET("/files/screen/:name", scH.ServeScreenThumb)

	// #52 投放视图：只要求登录。DOC-04 §3.7 规定访问门槛是大屏处于 published（否则 B0521），
	// 终端观众不持有 bi:screen:* 权限点，挂权限会让投放页对观众必 403。
	screens.GET("/:id/view", pubH.View)
}
