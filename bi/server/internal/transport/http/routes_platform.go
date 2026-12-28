package http

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"

	"bi/internal/handler"
	"bi/internal/service"
	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/response"
)

// RegisterPlatformRoutes 注册平台域路由：授权管理、地图服务、平台设置读取。
//
// 这些接口在历史上分属 routes_rbac.go（授权/设置）与 routes_screen.go（地图），
// 迁移后由 platform 模块统一注册：它们共享同一组依赖（LicenseService / MapService /
// 框架设置仓储），且是授权门禁白名单里唯一必须放行的业务接口。
//
// public 组不带鉴权（投放页与登录前都要能取地图配置、站点信息），protected 组已挂登录校验。
func RegisterPlatformRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	licenseH := do.MustInvoke[*handler.LicenseHandler](i)
	mapH := do.MustInvoke[*handler.MapHandler](i)
	platformSettings := do.MustInvoke[*service.PlatformSettings](i)

	// 授权管理：读取登录即可；导入/换钥是信任根写操作，须 system:platform:update
	// （种子仅授 admin）。路由仍在授权门禁白名单内，无授权时持码账号可导入自救。
	protected.GET("/license", licenseH.GetStatus)
	protected.POST("/license/import", perm("system:platform:update"), licenseH.Import)
	protected.GET("/license/fingerprint", licenseH.GetFingerprint)
	protected.GET("/license/public-key", licenseH.GetPublicKey)
	protected.PUT("/license/public-key", perm("system:platform:update"), licenseH.UpdatePublicKey)
	protected.PUT("/license/revoked", perm("system:platform:update"), licenseH.UpdateRevoked)

	// 地图与天地图服务（DOC-04 §3.9）：配置读取与 GeoJSON 免鉴权（投放页 <img>/地图物料直连），
	// 令牌校验是写操作，按权限总表只需登录。
	public.GET("/map/tianditu/config", mapH.GetTiandituConfig)
	protected.POST("/map/tianditu/verify", mapH.VerifyTiandituToken)
	public.GET("/map/geojson/:adcode", mapH.GetGeoJSON)

	// 平台设置（地图 / 通用 / 大屏默认 / 授权）：读取自带内置默认值，
	// 写入统一走框架的 PUT /settings（settings 子对象会被展平，权限码 system:setting:update）。
	protected.GET("/settings/platform", func(c *gin.Context) {
		out, err := platformSettings.All(c.Request.Context())
		if err != nil {
			response.FailErr(c, err)
			return
		}
		response.OK(c, gin.H{"settings": out})
	})

	// 免登录公开设置（DOC-04 §3.10）：只回 general.* 键，供登录前读取站点信息。
	public.GET("/settings/public", func(c *gin.Context) {
		out, err := platformSettings.Public(c.Request.Context())
		if err != nil {
			response.FailErr(c, err)
			return
		}
		response.OK(c, out)
	})
}
