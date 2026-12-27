package http

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"

	"bi/internal/handler"
	"kama/backend/pkg/adminserver"
)

// RegisterAssetRoutes 在 /api 组下注册资源管理接口（DOC-04 §3.15 #74~#78）。
// 资源文件静态访问走 public 组（`<img>`/`<video>` 直连无法携带 Bearer）。
func RegisterAssetRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	assetH := do.MustInvoke[*handler.AssetHandler](i)

	assets := protected.Group("/assets")
	assets.GET("", perm("bi:asset:list"), assetH.List)            // #74
	assets.POST("", perm("bi:asset:create"), assetH.Upload)       // #75
	assets.PUT("/:id", perm("bi:asset:update"), assetH.Rename)    // #76
	assets.DELETE("/:id", perm("bi:asset:delete"), assetH.Delete) // #77
	public.GET("/files/asset/:name", assetH.ServeAsset)           // #78 免鉴权
}
