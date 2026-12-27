package setup

import (
	"time"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/engine"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/dbcfg"
	"kama/backend/pkg/response"
)

// Handler 承载系统初始化引导 HTTP 接口。
type Handler struct {
	setup       *Service
	autoRestart bool
}

func NewHandler(setup *Service, autoRestart bool) *Handler {
	return &Handler{setup: setup, autoRestart: autoRestart}
}

// Status 返回初始化状态（免鉴权）
func (h *Handler) Status(c *gin.Context) {
	resp, err := h.setup.Status(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// DbTest 测试数据库连接（不落盘，免鉴权）
func (h *Handler) DbTest(c *gin.Context) {
	var form dbcfg.Form
	if err := handler.BindJSON(c, &form); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.setup.DbTest(c.Request.Context(), &form)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// SaveDb 保存数据库配置并可选自动重启服务使其生效（免鉴权）
func (h *Handler) SaveDb(c *gin.Context) {
	var form dbcfg.Form
	if err := handler.BindJSON(c, &form); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.setup.SaveDbConfig(c.Request.Context(), &form)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	if h.autoRestart {
		resp.Restarting = true
		engine.TriggerRestart(300 * time.Millisecond)
	}
	response.OK(c, resp)
}

// Initialize 创建首个管理员账号（免鉴权）
func (h *Handler) Initialize(c *gin.Context) {
	var req SetupReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.setup.Initialize(c.Request.Context(), &req, handler.CurrentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}
