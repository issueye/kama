package preference

import (
	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

// Handler 承载用户偏好 HTTP 接口。
type Handler struct {
	prefs *Service
}

func NewHandler(prefs *Service) *Handler {
	return &Handler{prefs: prefs}
}

// Get 读取当前登录用户的偏好配置
func (h *Handler) Get(c *gin.Context) {
	uid, ok := handler.CurrentUserUID(c)
	if !ok {
		response.Fail(c, errcode.A0200)
		return
	}
	resp, err := h.prefs.Get(c.Request.Context(), uid)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Update 更新当前登录用户的偏好配置
func (h *Handler) Update(c *gin.Context) {
	uid, ok := handler.CurrentUserUID(c)
	if !ok {
		response.Fail(c, errcode.A0200)
		return
	}
	var req PreferenceReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.prefs.Update(c.Request.Context(), uid, &req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}
