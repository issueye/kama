// Package handler 只做 HTTP 语义：绑定与校验入参、调 service、写统一响应包。
// 本文件是公告管理域的后台接口（DOC-04 §3.16 #79~#84）。
package handler

import (
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

// AnnouncementHandler 承接 /api/announcements/*。
type AnnouncementHandler struct {
	announcements *service.AnnouncementService
}

// NewAnnouncementHandler 由 di 装配；handler 只依赖 service。
func NewAnnouncementHandler(announcements *service.AnnouncementService) *AnnouncementHandler {
	return &AnnouncementHandler{announcements: announcements}
}

// List GET /api/announcements（#79）。
func (h *AnnouncementHandler) List(c *gin.Context) {
	var p pagex.Page
	if err := c.ShouldBindQuery(&p); err != nil {
		announceBindFail(c)
		return
	}
	var q service.AnnouncementQuery
	if err := c.ShouldBindQuery(&q); err != nil {
		announceBindFail(c)
		return
	}
	out, err := h.announcements.List(c.Request.Context(), p, q)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Create POST /api/announcements（#80）。
func (h *AnnouncementHandler) Create(c *gin.Context) {
	var req service.AnnouncementPayload
	if err := c.ShouldBindJSON(&req); err != nil {
		announceBindFail(c)
		return
	}
	out, err := h.announcements.Create(c.Request.Context(), announceUID(c), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// Update PUT /api/announcements/:id（#81）。
func (h *AnnouncementHandler) Update(c *gin.Context) {
	id, ok := announcePathID(c, "id")
	if !ok {
		return
	}
	var req service.AnnouncementPayload
	if err := c.ShouldBindJSON(&req); err != nil {
		announceBindFail(c)
		return
	}
	out, err := h.announcements.Update(c.Request.Context(), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// UpdateStatus PUT /api/announcements/:id/status（#82）。
func (h *AnnouncementHandler) UpdateStatus(c *gin.Context) {
	id, ok := announcePathID(c, "id")
	if !ok {
		return
	}
	var req struct {
		Status *int `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.Status == nil {
		response.Fail(c, errcode.A0100, errcode.WithMsg("请求参数格式不正确"))
		return
	}
	if err := h.announcements.UpdateStatus(c.Request.Context(), id, *req.Status); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// Delete DELETE /api/announcements/:id（#83）。
func (h *AnnouncementHandler) Delete(c *gin.Context) {
	id, ok := announcePathID(c, "id")
	if !ok {
		return
	}
	if err := h.announcements.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// Active GET /api/announcements/active?screenId=5（#84，投放页轮询，登录即可）。
func (h *AnnouncementHandler) Active(c *gin.Context) {
	raw := strings.TrimSpace(c.Query("screenId"))
	n, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || n == 0 {
		response.Fail(c, errcode.A0100, errcode.WithMsg("screenId 必须是正整数"))
		return
	}
	items, err := h.announcements.ActiveForScreen(c.Request.Context(), uint(n))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"items": items})
}

// announcePathID 解析路径参数为正整数主键；非法输入直接回 A0100 并中断。
func announcePathID(c *gin.Context, name string) (uint, bool) {
	raw := strings.TrimSpace(c.Param(name))
	n, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || n == 0 {
		response.Fail(c, errcode.A0100, errcode.WithMsg(name+" 必须是正整数"))
		return 0, false
	}
	return uint(n), true
}

// announceUID 取当前登录用户 id。
func announceUID(c *gin.Context) uint {
	return templateUID(c)
}

// announceBindFail 统一把绑定错误转成 A0100。
func announceBindFail(c *gin.Context) {
	response.Fail(c, errcode.A0100, errcode.WithMsg("请求参数格式不正确"))
}
