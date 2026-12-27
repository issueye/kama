package audit

import (
	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

// Handler 承载审计日志 HTTP 接口。
type Handler struct {
	audits *Service
}

func NewHandler(audits *Service) *Handler {
	return &Handler{audits: audits}
}

type listAuditReq struct {
	pagex.Page
	Action  string `form:"action"`
	Keyword string `form:"keyword"`
}

// List 分页查询操作审计
func (h *Handler) List(c *gin.Context) {
	var req listAuditReq
	if err := handler.BindQuery(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	req.Normalize()
	resp, err := h.audits.List(c.Request.Context(), req.Page, req.Action, req.Keyword)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}
