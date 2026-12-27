package http

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"

	"bi/internal/handler"
	"kama/backend/pkg/adminserver"
)

// RegisterTemplateRoutes 在 /api 组下注册模板与组合接口
// （DOC-04 §3.13 #57~#65、§3.14 #66~#73）。
// 缩略图静态访问走 public 组（`<img>` 直连无法携带 Bearer，文件名由 filestore 白名单校验）。
func RegisterTemplateRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	tplH := do.MustInvoke[*handler.TemplateHandler](i)
	cmpH := do.MustInvoke[*handler.CompositeHandler](i)

	tpls := protected.Group("/templates")
	tpls.GET("", perm("bi:template:list"), tplH.List)                                    // #57
	tpls.POST("", perm("bi:template:create"), tplH.Create)                               // #58
	tpls.GET("/categories", perm("bi:template:list"), tplH.Categories)                   // 类别下拉
	tpls.POST("/from-screen/:screenId", perm("bi:template:create"), tplH.SaveFromScreen) // #62
	tpls.GET("/:id", perm("bi:template:view"), tplH.Detail)                              // #59
	tpls.PUT("/:id", perm("bi:template:update"), tplH.Update)                            // #60
	tpls.DELETE("/:id", perm("bi:template:delete"), tplH.Delete)                         // #61
	tpls.POST("/:id/create-screen", perm("bi:template:use"), tplH.CreateScreen)          // #63
	tpls.POST("/:id/thumb", perm("bi:template:update"), tplH.UploadThumb)                // #64
	public.GET("/files/template/:name", tplH.ServeTemplateThumb)                         // #65 免鉴权

	cmps := protected.Group("/composites")
	cmps.GET("", perm("bi:composite:list"), cmpH.List)                            // #66
	cmps.POST("", perm("bi:composite:create"), cmpH.Create)                       // #67
	cmps.GET("/categories", perm("bi:composite:list"), cmpH.Categories)           // 类别下拉
	cmps.POST("/from-widgets", perm("bi:composite:create"), cmpH.SaveFromWidgets) // #71
	cmps.GET("/:id", perm("bi:composite:view"), cmpH.Detail)                      // #68
	cmps.PUT("/:id", perm("bi:composite:update"), cmpH.Update)                    // #69
	cmps.DELETE("/:id", perm("bi:composite:delete"), cmpH.Delete)                 // #70
	cmps.POST("/:id/thumb", perm("bi:composite:update"), cmpH.UploadThumb)        // #72
	public.GET("/files/composite/:name", cmpH.ServeCompositeThumb)                // #73 免鉴权
}
