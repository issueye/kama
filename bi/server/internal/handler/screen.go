// Package handler 只做 HTTP 语义：绑定与校验入参、调 service、写统一响应包。
// 不 import gorm，不写业务判断（DOC-02 §2.1 硬约束 1）。
// 本文件是大屏域的后台接口（DOC-04 §3.1 #41~#51）；投放视图见 public.go。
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

// ScreenHandler 承接 /api/screens/*。
type ScreenHandler struct {
	screens *service.ScreenService
	widgets *service.WidgetService
}

// NewScreenHandler 由 di 装配；handler 只依赖 service。
func NewScreenHandler(screens *service.ScreenService, widgets *service.WidgetService) *ScreenHandler {
	return &ScreenHandler{screens: screens, widgets: widgets}
}

// List GET /api/screens（#41）。列表项不含 widgets，额外带 widgetCount。
func (h *ScreenHandler) List(c *gin.Context) {
	var p pagex.Page
	if err := c.ShouldBindQuery(&p); err != nil {
		screenBindFail(c, err)
		return
	}
	var q service.ScreenQuery
	if err := c.ShouldBindQuery(&q); err != nil {
		screenBindFail(c, err)
		return
	}
	out, err := h.screens.List(c.Request.Context(), p, q)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Categories GET /api/screens/categories。类别下拉，供列表筛选。
func (h *ScreenHandler) Categories(c *gin.Context) {
	out, err := h.screens.Categories(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"categories": out})
}

// Create POST /api/screens（#42）。
func (h *ScreenHandler) Create(c *gin.Context) {
	var req service.ScreenReq
	if err := c.ShouldBindJSON(&req); err != nil {
		screenBindFail(c, err)
		return
	}
	out, err := h.screens.Create(c.Request.Context(), screenUID(c), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// Detail GET /api/screens/:id（#43），含按 z 升序的组件。
func (h *ScreenHandler) Detail(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	out, err := h.screens.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Update PUT /api/screens/:id（#44）。code 与 status 不经此接口变更。
func (h *ScreenHandler) Update(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	var req service.ScreenReq
	if err := c.ShouldBindJSON(&req); err != nil {
		screenBindFail(c, err)
		return
	}
	out, err := h.screens.Update(c.Request.Context(), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// UploadThumb POST /api/screens/:id/thumb（#53，multipart/form-data，字段 file）。
// 5MB 上限在读取前按 multipart 头拦截，读入内存后再交给 service 做魔数判定与落盘。
func (h *ScreenHandler) UploadThumb(c *gin.Context) {
	id, ok := screenPathID(c, "id")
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
	url, err := h.screens.UploadThumb(c.Request.Context(), id, content)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"thumb": url})
}

// ServeScreenThumb GET /api/files/screen/:name（#54，免鉴权）。
// `<img>` 无法携带 Bearer，故静态访问不做认证；安全性靠 :name 的 UUID+扩展名
// 白名单校验兜底（filestore.Open 对穿越形态一律拒绝）。
func (h *ScreenHandler) ServeScreenThumb(c *gin.Context) {
	url := filestore.URLPrefix + c.Param("name")
	f, contentType, err := filestore.Open(filestore.ScreenDir, url)
	if err != nil {
		c.Status(http.StatusNotFound)
		return
	}
	defer f.Close()
	c.Header("Content-Type", contentType)
	c.Header("Cache-Control", "public, max-age=86400")
	if _, err := io.Copy(c.Writer, f); err != nil {
		// 响应已开始写，无法再改状态码：记录即可，由中间件日志兜底观测。
		logx.L().Warn("简介图响应中断", "name", c.Param("name"), "error", err)
	}
}

// Delete DELETE /api/screens/:id（#45），级联物理删除组件、软删大屏。
func (h *ScreenHandler) Delete(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	if err := h.screens.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// Copy POST /api/screens/:id/copy（#46）。
func (h *ScreenHandler) Copy(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	out, err := h.screens.Copy(c.Request.Context(), id, screenUID(c), currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// Export GET /api/screens/:id/export（DOC-04 §3.11 #55）：导出大屏元数据 + 全量组件。
func (h *ScreenHandler) Export(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	out, err := h.screens.Export(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Import POST /api/screens/import（DOC-04 §3.12 #56）：导入 JSON 载荷为新建大屏。
func (h *ScreenHandler) Import(c *gin.Context) {
	var req service.ScreenExportFile
	if err := c.ShouldBindJSON(&req); err != nil {
		screenBindFail(c, err)
		return
	}
	out, err := h.screens.Import(c.Request.Context(), screenUID(c), &req, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	resp := gin.H{"id": out.ID, "name": out.Name}
	if len(out.Warnings) > 0 {
		resp["warnings"] = out.Warnings
	}
	response.Created(c, resp)
}

// ChangeStatus PUT /api/screens/:id/status（#47）：发布 / 下线 / 回草稿。
func (h *ScreenHandler) ChangeStatus(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	var body struct {
		Status string `json:"status"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		screenBindFail(c, err)
		return
	}
	out, err := h.screens.ChangeStatus(c.Request.Context(), id, strings.TrimSpace(body.Status))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// ResetPublishToken POST /api/screens/:id/publish-token/reset（#108）：重置投放令牌，旧链接立即失效。
func (h *ScreenHandler) ResetPublishToken(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	out, err := h.screens.ResetPublishToken(c.Request.Context(), id, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// RevokePublishToken POST /api/screens/:id/publish-token/revoke（#109）：撤销投放令牌，旧链接立即 403。
func (h *ScreenHandler) RevokePublishToken(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	out, err := h.screens.RevokePublishToken(c.Request.Context(), id, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// ListWidgets GET /api/screens/:id/widgets，按 z 升序。
func (h *ScreenHandler) ListWidgets(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	out, err := h.widgets.List(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"widgets": out})
}

// SaveWidgets PUT /api/screens/:id/widgets（#48）：全量保存（DOC-04 §3.8）。
func (h *ScreenHandler) SaveWidgets(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	var req service.SaveWidgetsReq
	if err := c.ShouldBindJSON(&req); err != nil {
		screenBindFail(c, err)
		return
	}
	out, err := h.widgets.Save(c.Request.Context(), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// CreateWidget POST /api/screens/:id/widgets（#49）。
func (h *ScreenHandler) CreateWidget(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	var in service.WidgetItem
	if err := c.ShouldBindJSON(&in); err != nil {
		screenBindFail(c, err)
		return
	}
	out, err := h.widgets.Create(c.Request.Context(), id, in)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// UpdateWidget PUT /api/screens/:id/widgets/:widgetId（#50）。
func (h *ScreenHandler) UpdateWidget(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	widgetID, ok := screenPathID(c, "widgetId")
	if !ok {
		return
	}
	var in service.WidgetItem
	if err := c.ShouldBindJSON(&in); err != nil {
		screenBindFail(c, err)
		return
	}
	out, err := h.widgets.Update(c.Request.Context(), id, widgetID, in)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// DeleteWidget DELETE /api/screens/:id/widgets/:widgetId（#51）。
func (h *ScreenHandler) DeleteWidget(c *gin.Context) {
	id, ok := screenPathID(c, "id")
	if !ok {
		return
	}
	widgetID, ok := screenPathID(c, "widgetId")
	if !ok {
		return
	}
	if err := h.widgets.Delete(c.Request.Context(), id, widgetID); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// screenPathID 解析路径参数为正整数主键；非法输入直接回 A0100 并中断。
func screenPathID(c *gin.Context, name string) (uint, bool) {
	raw := strings.TrimSpace(c.Param(name))
	n, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || n == 0 {
		response.Fail(c, errcode.A0100, errcode.WithMsg(name+" 必须是正整数"))
		return 0, false
	}
	return uint(n), true
}

// screenUID 取当前登录用户 id。认证中间件由 RBAC 域提供，尚未写入时返回 0，
// owner_id 落 0 不影响业务（接线后自动带上真实用户）。
func screenUID(c *gin.Context) uint {
	uid, _ := currentUserUID(c)
	return uid
}

// screenBindFail 统一把绑定错误转成 A0100，不回显 gin 的原始错误串（可能泄漏字段结构与 SQL 片段）。
func screenBindFail(c *gin.Context, _ error) {
	response.Fail(c, errcode.A0100, errcode.WithMsg("请求参数格式不正确"))
}
