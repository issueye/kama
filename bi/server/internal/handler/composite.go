// Package handler 只做 HTTP 语义：绑定与校验入参、调 service、写统一响应包。
// 本文件是组合域的后台接口（DOC-04 §3.14 #66~#73）。
package handler

import (
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"bi/internal/pkg/filestore"
	"bi/internal/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/logx"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

// CompositeHandler 承接 /api/composites/*。
type CompositeHandler struct {
	composites *service.CompositeService
}

// NewCompositeHandler 由 di 装配；handler 只依赖 service。
func NewCompositeHandler(composites *service.CompositeService) *CompositeHandler {
	return &CompositeHandler{composites: composites}
}

// List GET /api/composites（#66）。列表项不含 widgets，额外带 widgetCount。
func (h *CompositeHandler) List(c *gin.Context) {
	var p pagex.Page
	if err := c.ShouldBindQuery(&p); err != nil {
		compositeBindFail(c)
		return
	}
	var q service.CompositeQuery
	if err := c.ShouldBindQuery(&q); err != nil {
		compositeBindFail(c)
		return
	}
	out, err := h.composites.List(c.Request.Context(), p, q)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Categories GET /api/composites/categories。类别下拉，供列表筛选。
func (h *CompositeHandler) Categories(c *gin.Context) {
	out, err := h.composites.Categories(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"categories": out})
}

// Detail GET /api/composites/:id（#68），含相对坐标组件。
func (h *CompositeHandler) Detail(c *gin.Context) {
	id, ok := compositePathID(c, "id")
	if !ok {
		return
	}
	out, err := h.composites.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Create POST /api/composites（#67）。
func (h *CompositeHandler) Create(c *gin.Context) {
	var req service.CompositeReq
	if err := c.ShouldBindJSON(&req); err != nil {
		compositeBindFail(c)
		return
	}
	if req.Widgets == nil {
		// 区分"未传"与"空数组"：未传视为缺参，空数组由 service 回 widgets 语义错误。
		req.Widgets = []service.CompositeWidgetItem{}
	}
	out, err := h.composites.Create(c.Request.Context(), compositeUID(c), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// Update PUT /api/composites/:id（#69）。
func (h *CompositeHandler) Update(c *gin.Context) {
	id, ok := compositePathID(c, "id")
	if !ok {
		return
	}
	var req service.CompositeReq
	if err := c.ShouldBindJSON(&req); err != nil {
		compositeBindFail(c)
		return
	}
	out, err := h.composites.Update(c.Request.Context(), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Delete DELETE /api/composites/:id（#70）。
func (h *CompositeHandler) Delete(c *gin.Context) {
	id, ok := compositePathID(c, "id")
	if !ok {
		return
	}
	if err := h.composites.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// SaveFromWidgets POST /api/composites/from-widgets（#71）：从组件数组另存为组合。
func (h *CompositeHandler) SaveFromWidgets(c *gin.Context) {
	var req service.CompositeReq
	if err := c.ShouldBindJSON(&req); err != nil {
		compositeBindFail(c)
		return
	}
	if req.Widgets == nil {
		req.Widgets = []service.CompositeWidgetItem{}
	}
	out, err := h.composites.Create(c.Request.Context(), compositeUID(c), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// UploadThumb POST /api/composites/:id/thumb（#72，multipart/form-data，字段 file）。
func (h *CompositeHandler) UploadThumb(c *gin.Context) {
	id, ok := compositePathID(c, "id")
	if !ok {
		return
	}
	fh, err := c.FormFile("file")
	if err != nil {
		response.Fail(c, errcode.A0100, errcode.WithMsg("缺少上传文件字段 file"))
		return
	}
	if fh.Size > filestore.MaxImageBytes {
		response.Fail(c, errcode.A0100, errcode.WithMsg("图片不能超过 5MB"))
		return
	}
	src, err := fh.Open()
	if err != nil {
		response.Fail(c, errcode.A0100, errcode.WithMsg("读取上传文件失败"))
		return
	}
	defer src.Close()
	content, err := io.ReadAll(io.LimitReader(src, filestore.MaxImageBytes+1))
	if err != nil {
		response.Fail(c, errcode.A0100, errcode.WithMsg("读取上传文件失败"))
		return
	}
	url, err := h.composites.UploadThumb(c.Request.Context(), id, content)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"thumb": url})
}

// ServeCompositeThumb GET /api/files/composite/:name（#73，免鉴权）。
func (h *CompositeHandler) ServeCompositeThumb(c *gin.Context) {
	url := filestore.CompositeURLPrefix + c.Param("name")
	f, contentType, err := filestore.OpenWithPrefix(filestore.CompositeDir, filestore.CompositeURLPrefix, url)
	if err != nil {
		c.Status(http.StatusNotFound)
		return
	}
	defer f.Close()
	c.Header("Content-Type", contentType)
	c.Header("Cache-Control", "public, max-age=86400")
	if _, err := io.Copy(c.Writer, f); err != nil {
		logx.L().Warn("组合缩略图响应中断", "name", c.Param("name"), "error", err)
	}
}

// compositePathID 解析路径参数为正整数主键；非法输入直接回 A0100 并中断。
func compositePathID(c *gin.Context, name string) (uint, bool) {
	raw := strings.TrimSpace(c.Param(name))
	n, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || n == 0 {
		response.Fail(c, errcode.A0100, errcode.WithMsg(name+" 必须是正整数"))
		return 0, false
	}
	return uint(n), true
}

// compositeUID 取当前登录用户 id。
func compositeUID(c *gin.Context) uint {
	return templateUID(c)
}

// compositeBindFail 统一把绑定错误转成 A0100。
func compositeBindFail(c *gin.Context) {
	response.Fail(c, errcode.A0100, errcode.WithMsg("请求参数格式不正确"))
}
