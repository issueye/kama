package setting

import (
	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/response"
)

// Handler 承载系统设置与特性开关 HTTP 接口。
type Handler struct {
	settings *Service
}

func NewHandler(settings *Service) *Handler {
	return &Handler{settings: settings}
}

// Get 读取系统全局配置与特性列表
func (h *Handler) Get(c *gin.Context) {
	category := c.Query("category")
	resp, err := h.settings.Get(c.Request.Context(), category)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Features 获取当前启用的特性字典（只需登录）
func (h *Handler) Features(c *gin.Context) {
	features := h.settings.Features(c.Request.Context())
	response.OK(c, features)
}

// Update 更新系统全局配置与特性参数
func (h *Handler) Update(c *gin.Context) {
	var req map[string]any
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.settings.Update(c.Request.Context(), req, handler.CurrentUsername(c), handler.CurrentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}
