package auth

import (
	"strings"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
)

// Handler 承载认证、菜单与个人中心 HTTP 接口。
type Handler struct {
	auth *Service
}

func NewHandler(auth *Service) *Handler {
	return &Handler{auth: auth}
}

// Login 用户登录
func (h *Handler) Login(c *gin.Context) {
	var req LoginReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.auth.Login(c.Request.Context(), &req, handler.CurrentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Refresh 刷新访问令牌
func (h *Handler) Refresh(c *gin.Context) {
	var req struct {
		RefreshToken string `json:"refreshToken"`
	}
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	token := strings.TrimSpace(req.RefreshToken)
	if token == "" {
		response.Fail(c, errcode.A0200)
		return
	}
	resp, err := h.auth.Refresh(c.Request.Context(), token)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Logout 退出登录
func (h *Handler) Logout(c *gin.Context) {
	uid, _ := handler.CurrentUserUID(c)
	if err := h.auth.Logout(c.Request.Context(), uid, handler.CurrentUsername(c), handler.CurrentClientIP(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// Me 获取当前登录用户个人资料与权限点
func (h *Handler) Me(c *gin.Context) {
	uid, ok := handler.CurrentUserUID(c)
	if !ok {
		response.Fail(c, errcode.A0200)
		return
	}
	resp, err := h.auth.Profile(c.Request.Context(), uid)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Menus 获取当前用户可见的多级菜单树
func (h *Handler) Menus(c *gin.Context) {
	uid, ok := handler.CurrentUserUID(c)
	if !ok {
		response.Fail(c, errcode.A0200)
		return
	}
	resp, err := h.auth.Menus(c.Request.Context(), uid)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// ChangePassword 修改本人口令
func (h *Handler) ChangePassword(c *gin.Context) {
	uid, ok := handler.CurrentUserUID(c)
	if !ok {
		response.Fail(c, errcode.A0200)
		return
	}
	var req ChangePasswordReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	if err := h.auth.ChangePassword(c.Request.Context(), uid, &req, handler.CurrentClientIP(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// UpdateProfile 修改本人资料
func (h *Handler) UpdateProfile(c *gin.Context) {
	uid, ok := handler.CurrentUserUID(c)
	if !ok {
		response.Fail(c, errcode.A0200)
		return
	}
	var req UpdateProfileReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	if err := h.auth.UpdateProfile(c.Request.Context(), uid, &req, handler.CurrentClientIP(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}
