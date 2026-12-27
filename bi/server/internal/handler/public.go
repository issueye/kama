package handler

import (
	"strings"

	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/response"
)

// PublicHandler 是投放视图入口：面向大屏终端观众，不属于后台管理界面。
type PublicHandler struct {
	screens *service.ScreenService
}

// NewPublicHandler 由 di 装配。
func NewPublicHandler(screens *service.ScreenService) *PublicHandler {
	return &PublicHandler{screens: screens}
}

// View GET /api/screens/:id/view（DOC-04 §3.1 #52）。
//
// 鉴权口径：DOC-04 §3.7 规定投放视图只要求大屏处于 published，未发布/已下线一律 B0521；
// §1.3 又把 B0521 定义为"投放页专用提示"。可见访问控制落在大屏状态而非后台权限点上，
// 因此本路由只挂认证中间件、不挂 bi:screen:* 权限（后端计划 B15 同口径）。
// 出参只有画布与组件，不含 status/ownerId/remark 等后台字段。
func (h *PublicHandler) View(c *gin.Context) {
	key := strings.TrimSpace(c.Param("id"))
	out, err := h.screens.View(c.Request.Context(), key)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}
