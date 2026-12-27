package http

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"

	"bi/internal/handler"
	"kama/backend/pkg/adminserver"
)

// RegisterPublishRoutes 装配免登录投放通道（DOC-04 §3.19 #99~#101）。
//
// 该命名空间**刻意不挂鉴权与权限**：终端观众（电视墙、外部大屏）没有账号也没有 BI 权限点，
// 身份由「大屏处于 published + 投放令牌匹配」自证，全部规则在 service.PublishService 内。
// 三个端点一律只读，写接口不进本命名空间。
//
// 路径参数命名 :code 与 /screens/:id 的同层通配段互不相干（各自独立的基数树分支），
// 取值可以是 UUID code，也可以是数字主键，由 ScreenService 判别。
func RegisterPublishRoutes(public, _ *gin.RouterGroup, i *do.Injector, _ adminserver.PermChecker) {
	pubH := do.MustInvoke[*handler.PublishHandler](i)

	publish := public.Group("/publish/screens")
	publish.GET("/:code/view", pubH.View)                   // #99 投放视图（免令牌外的一切鉴权）
	publish.POST("/:code/query/batch", pubH.QueryBatch)     // #100 匿名批量取数（受大屏引用数据集白名单约束）
	publish.GET("/:code/announcements", pubH.Announcements) // #101 投放页公告
}
