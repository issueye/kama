package rbac

import (
	"github.com/gin-gonic/gin"
	"kama/backend/pkg/response"
)

// DashboardHandler 承载工作台概览 HTTP 接口。
type DashboardHandler struct {
	dash *DashboardService
}

func NewDashboardHandler(dash *DashboardService) *DashboardHandler {
	return &DashboardHandler{dash: dash}
}

// Overview 工作台统计概览
func (h *DashboardHandler) Overview(c *gin.Context) {
	resp, err := h.dash.Overview(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}
