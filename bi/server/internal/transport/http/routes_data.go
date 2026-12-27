package http

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"

	"bi/internal/handler"
	"bi/internal/service"
	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/middleware"
)

// RegisterDataRoutes 在 /api 组下注册 /datasources/* 与 /datasets/*（DOC-04 §3.1 #21~#40）。
// 全部接口都需登录；除 test 与取数类接口按权限表挂 bi:datasource:test / bi:dataset:query 外，
// 其余逐条对照权限编码（DOC-04 §1.4）。public 参数留空不用。
func RegisterDataRoutes(_, protected *gin.RouterGroup, i *do.Injector, perm adminserver.PermChecker) {
	dsH := do.MustInvoke[*handler.DataSourceHandler](i)
	dtH := do.MustInvoke[*handler.DatasetHandler](i)

	// datasetScope 收敛取数范围（DOC-04 §3.1 #39/#40）：
	// 持有 bi:dataset:query 的账号（开发/管理员）不受限；只持 bi:screen:view 的只读访客
	// 打开投放页时，范围被收敛到「全部已发布大屏实际引用的数据集」。
	// 范围推导失败 -> 空集合（失败关闭），绝不放行全量查询。
	datasetScope := func(c *gin.Context) {
		if middleware.HasAnyPermission(c, []string{"bi:dataset:query"}) {
			c.Next()
			return
		}
		allowed := map[uint]struct{}{}
		if svc, err := do.Invoke[*service.ScreenService](i); err == nil && svc != nil {
			if set, sErr := svc.PublishedDatasetIDs(c.Request.Context()); sErr == nil && set != nil {
				allowed = set
			}
		}
		c.Request = c.Request.WithContext(service.WithDatasetScope(c.Request.Context(), allowed))
		c.Next()
	}

	// —— 数据源（#21~#30）——
	protected.GET("/datasources", perm("bi:datasource:list"), dsH.List)
	protected.GET("/datasources/options", perm("bi:datasource:list"), dsH.Options)
	protected.POST("/datasources/test", perm("bi:datasource:test"), dsH.Test)
	protected.POST("/datasources", perm("bi:datasource:create"), dsH.Create)
	protected.GET("/datasources/:id", perm("bi:datasource:list"), dsH.Detail)
	protected.PUT("/datasources/:id", perm("bi:datasource:update"), dsH.Update)
	protected.DELETE("/datasources/:id", perm("bi:datasource:delete"), dsH.Delete)
	protected.PUT("/datasources/:id/status", perm("bi:datasource:status"), dsH.SetStatus)
	protected.POST("/datasources/:id/test", perm("bi:datasource:test"), dsH.TestSaved)
	protected.GET("/datasources/:id/tables", perm("bi:datasource:table"), dsH.Tables)

	// —— 数据集（#31~#40）——
	protected.GET("/datasets", perm("bi:dataset:list"), dtH.List)
	protected.GET("/datasets/options", perm("bi:dataset:list"), dtH.Options)
	protected.POST("/datasets/analyze", perm("bi:dataset:preview"), dtH.Analyze)
	protected.POST("/datasets/test-script", perm("bi:dataset:preview"), dtH.TestScript)
	// #40 批量取数：持有 bi:dataset:query 全量放行；只持 bi:screen:view 的只读访客按
	// 「已发布大屏引用的数据集」收敛（datasetScope）——否则 viewer 打开投放页必然空态。
	protected.POST("/datasets/query/batch", perm("bi:dataset:query", "bi:screen:view"), datasetScope, dtH.Batch)
	protected.POST("/datasets", perm("bi:dataset:create"), dtH.Create)
	protected.GET("/datasets/:id", perm("bi:dataset:list"), dtH.Detail)
	protected.PUT("/datasets/:id", perm("bi:dataset:update"), dtH.Update)
	protected.DELETE("/datasets/:id", perm("bi:dataset:delete"), dtH.Delete)
	protected.POST("/datasets/:id/preview", perm("bi:dataset:preview"), dtH.Preview)
	// #39 单条取数（非可视 dataset 组件用）：与批量同一口径——持有 bi:dataset:query 不受限，
	// 只读访客按「已发布大屏引用的数据集」收敛。
	protected.POST("/datasets/:id/query", perm("bi:dataset:query", "bi:screen:view"), datasetScope, dtH.Query)
	protected.POST("/datasets/:id/execute", perm("bi:dataset:query"), dtH.Execute)
}
