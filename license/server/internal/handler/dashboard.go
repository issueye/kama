package handler

import (
	"github.com/gin-gonic/gin"

	"kama/backend/pkg/response"
	"license/internal/service"
)

// DashboardHandler 承载工作台统计接口。
type DashboardHandler struct{ dashboard *service.DashboardService }

func NewDashboardHandler(dashboard *service.DashboardService) *DashboardHandler {
	return &DashboardHandler{dashboard: dashboard}
}

// Overview 输出工作台统计：总量/在期/已到期/永久、版本分布、临期与最新授权、最近审计。
func (h *DashboardHandler) Overview(c *gin.Context) {
	resp, err := h.dashboard.Overview(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}
