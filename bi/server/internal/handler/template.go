// Package handler 只做 HTTP 语义：绑定与校验入参、调 service、写统一响应包。
// 本文件是模板域的后台接口（DOC-04 §3.13 #57~#65）。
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

// TemplateHandler 承接 /api/templates/*。
type TemplateHandler struct {
	templates *service.TemplateService
}

// NewTemplateHandler 由 di 装配；handler 只依赖 service。
func NewTemplateHandler(templates *service.TemplateService) *TemplateHandler {
	return &TemplateHandler{templates: templates}
}

// List GET /api/templates（#57）。列表项不含 widgets，额外带 widgetCount。
func (h *TemplateHandler) List(c *gin.Context) {
	var p pagex.Page
	if err := c.ShouldBindQuery(&p); err != nil {
		templateBindFail(c)
		return
	}
	var q service.TemplateQuery
	if err := c.ShouldBindQuery(&q); err != nil {
		templateBindFail(c)
		return
	}
	out, err := h.templates.List(c.Request.Context(), p, q)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Categories GET /api/templates/categories。类别下拉，供列表筛选。
func (h *TemplateHandler) Categories(c *gin.Context) {
	out, err := h.templates.Categories(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"categories": out})
}

// Detail GET /api/templates/:id（#59），含组件快照。
func (h *TemplateHandler) Detail(c *gin.Context) {
	id, ok := templatePathID(c, "id")
	if !ok {
		return
	}
	out, err := h.templates.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Create POST /api/templates（#58）。
func (h *TemplateHandler) Create(c *gin.Context) {
	var req service.TemplateReq
	if err := c.ShouldBindJSON(&req); err != nil {
		templateBindFail(c)
		return
	}
	out, err := h.templates.Create(c.Request.Context(), templateUID(c), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// Update PUT /api/templates/:id（#60）。
func (h *TemplateHandler) Update(c *gin.Context) {
	id, ok := templatePathID(c, "id")
	if !ok {
		return
	}
	var req service.TemplateReq
	if err := c.ShouldBindJSON(&req); err != nil {
		templateBindFail(c)
		return
	}
	out, err := h.templates.Update(c.Request.Context(), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Delete DELETE /api/templates/:id（#61）。
func (h *TemplateHandler) Delete(c *gin.Context) {
	id, ok := templatePathID(c, "id")
	if !ok {
		return
	}
	if err := h.templates.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// SaveFromScreen POST /api/templates/from-screen/:screenId（#62）：从大屏另存为模板。
func (h *TemplateHandler) SaveFromScreen(c *gin.Context) {
	screenID, ok := templatePathID(c, "screenId")
	if !ok {
		return
	}
	var req service.TemplateFromScreenReq
	if err := c.ShouldBindJSON(&req); err != nil {
		templateBindFail(c)
		return
	}
	out, err := h.templates.SaveFromScreen(c.Request.Context(), templateUID(c), screenID, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// CreateScreen POST /api/templates/:id/create-screen（#63）：用模板新建大屏。
func (h *TemplateHandler) CreateScreen(c *gin.Context) {
	id, ok := templatePathID(c, "id")
	if !ok {
		return
	}
	var req service.TemplateCreateScreenReq
	if err := c.ShouldBindJSON(&req); err != nil {
		templateBindFail(c)
		return
	}
	out, err := h.templates.CreateScreen(c.Request.Context(), templateUID(c), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, gin.H{"id": out.ID, "name": out.Name})
}

// UploadThumb POST /api/templates/:id/thumb（#64，multipart/form-data，字段 file）。
func (h *TemplateHandler) UploadThumb(c *gin.Context) {
	id, ok := templatePathID(c, "id")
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
	url, err := h.templates.UploadThumb(c.Request.Context(), id, content)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"thumb": url})
}

// ServeTemplateThumb GET /api/files/template/:name（#65，免鉴权）。
func (h *TemplateHandler) ServeTemplateThumb(c *gin.Context) {
	url := filestore.TemplateURLPrefix + c.Param("name")
	f, contentType, err := filestore.OpenWithPrefix(filestore.TemplateDir, filestore.TemplateURLPrefix, url)
	if err != nil {
		c.Status(http.StatusNotFound)
		return
	}
	defer f.Close()
	c.Header("Content-Type", contentType)
	c.Header("Cache-Control", "public, max-age=86400")
	if _, err := io.Copy(c.Writer, f); err != nil {
		logx.L().Warn("模板缩略图响应中断", "name", c.Param("name"), "error", err)
	}
}

// templatePathID 解析路径参数为正整数主键；非法输入直接回 A0100 并中断。
func templatePathID(c *gin.Context, name string) (uint, bool) {
	raw := strings.TrimSpace(c.Param(name))
	n, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || n == 0 {
		response.Fail(c, errcode.A0100, errcode.WithMsg(name+" 必须是正整数"))
		return 0, false
	}
	return uint(n), true
}

// templateUID 取当前登录用户 id。
func templateUID(c *gin.Context) uint {
	uid, _ := currentUserUID(c)
	return uid
}

// templateBindFail 统一把绑定错误转成 A0100。
func templateBindFail(c *gin.Context) {
	response.Fail(c, errcode.A0100, errcode.WithMsg("请求参数格式不正确"))
}
