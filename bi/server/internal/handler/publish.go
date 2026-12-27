package handler

import (
	"strings"

	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

// PublishHandler 是免登录投放通道入口（DOC-04 §3.19 #99~#101）：路由不挂 auth 与 perm，
// 身份由大屏状态 + 投放令牌自证；handler 只做参数绑定与响应包装，规则全在 service.PublishService。
// 本文件属大屏域开发者维护。
type PublishHandler struct {
	publish *service.PublishService
}

// NewPublishHandler 由 di 装配。
func NewPublishHandler(publish *service.PublishService) *PublishHandler {
	return &PublishHandler{publish: publish}
}

// View GET /api/publish/screens/:code/view?token=xxx（#99）。
// 响应体与 GET /api/screens/{id}/view（#52）逐字段一致，差别只在鉴权方式。
func (h *PublishHandler) View(c *gin.Context) {
	out, err := h.publish.View(c.Request.Context(), c.Param("code"), c.Query("token"))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// QueryBatch POST /api/publish/screens/:code/query/batch（#100）。
// body = #40 BatchReq 全字段 + 顶层 token；长度 1..200 越界回 A0100（沿用 #40）。
func (h *PublishHandler) QueryBatch(c *gin.Context) {
	var req service.PublishBatchReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	if len(req.Queries) == 0 {
		response.Fail(c, errcode.A0100, errcode.WithMsg("queries 不能为空"))
		return
	}
	if len(req.Queries) > 200 {
		response.Fail(c, errcode.A0100, errcode.WithMsg("单次批量取数不得超过 200 项"))
		return
	}
	results, err := h.publish.QueryBatch(c.Request.Context(), c.Param("code"), strings.TrimSpace(req.Token), req.Queries)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"results": results})
}

// Announcements GET /api/publish/screens/:code/announcements?token=xxx（#101），语义同 #84。
func (h *PublishHandler) Announcements(c *gin.Context) {
	items, err := h.publish.Announcements(c.Request.Context(), c.Param("code"), c.Query("token"))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"items": items})
}
