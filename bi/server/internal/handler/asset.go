// Package handler 只做 HTTP 语义：绑定与校验入参、调 service、写统一响应包。
// 本文件是资源管理域的后台接口（DOC-04 §3.15 #74~#78）。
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
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

// AssetHandler 承接 /api/assets/* 与资源文件静态访问。
type AssetHandler struct {
	assets *service.AssetService
}

// NewAssetHandler 由 di 装配；handler 只依赖 service。
func NewAssetHandler(assets *service.AssetService) *AssetHandler {
	return &AssetHandler{assets: assets}
}

// List GET /api/assets（#74）。
func (h *AssetHandler) List(c *gin.Context) {
	var p pagex.Page
	if err := c.ShouldBindQuery(&p); err != nil {
		assetBindFail(c)
		return
	}
	var q service.AssetQuery
	if err := c.ShouldBindQuery(&q); err != nil {
		assetBindFail(c)
		return
	}
	out, err := h.assets.List(c.Request.Context(), p, q)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Upload POST /api/assets（#75，multipart/form-data，字段 file，可选 name）。
func (h *AssetHandler) Upload(c *gin.Context) {
	fh, err := c.FormFile("file")
	if err != nil {
		response.Fail(c, errcode.A0100, errcode.WithMsg("缺少上传文件字段 file"))
		return
	}
	// 先按媒体总上限拦截，避免超大请求体被整读进内存；图片的更严上限由 service 按魔数判定后执行。
	if fh.Size > h.assets.MaxMediaBytes() {
		response.Fail(c, errcode.A0100, errcode.WithMsg("上传文件超出大小上限"))
		return
	}
	src, err := fh.Open()
	if err != nil {
		response.Fail(c, errcode.A0100, errcode.WithMsg("读取上传文件失败"))
		return
	}
	defer src.Close()
	content, err := io.ReadAll(io.LimitReader(src, h.assets.MaxMediaBytes()+1))
	if err != nil {
		response.Fail(c, errcode.A0100, errcode.WithMsg("读取上传文件失败"))
		return
	}
	// 可选 name 覆盖显示名（DOC-04 §3.15 #75）；缺省取原始文件名去扩展名。
	name := c.PostForm("name")
	out, err := h.assets.Upload(c.Request.Context(), assetUID(c), fh.Filename, name, content)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, out)
}

// Rename PUT /api/assets/:id（#76）。
func (h *AssetHandler) Rename(c *gin.Context) {
	id, ok := assetPathID(c, "id")
	if !ok {
		return
	}
	var req service.AssetRenameReq
	if err := c.ShouldBindJSON(&req); err != nil {
		assetBindFail(c)
		return
	}
	out, err := h.assets.Rename(c.Request.Context(), id, req.Name)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, out)
}

// Delete DELETE /api/assets/:id（#77）。
func (h *AssetHandler) Delete(c *gin.Context) {
	id, ok := assetPathID(c, "id")
	if !ok {
		return
	}
	if err := h.assets.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// ServeAsset GET /api/files/asset/:name（#78，免鉴权）。
// 用 http.ServeContent 承接：自带 Range/条件请求处理，视频拖动进度条依赖 Range。
func (h *AssetHandler) ServeAsset(c *gin.Context) {
	url := filestore.AssetURLPrefix + c.Param("name")
	f, contentType, err := filestore.OpenAsset(filestore.AssetDir, url)
	if err != nil {
		c.Status(http.StatusNotFound)
		return
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		c.Status(http.StatusNotFound)
		return
	}
	c.Header("Content-Type", contentType)
	c.Header("Cache-Control", "public, max-age=86400")
	http.ServeContent(c.Writer, c.Request, "", fi.ModTime(), f)
}

// assetPathID 解析路径参数为正整数主键；非法输入直接回 A0100 并中断。
func assetPathID(c *gin.Context, name string) (uint, bool) {
	raw := strings.TrimSpace(c.Param(name))
	n, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || n == 0 {
		response.Fail(c, errcode.A0100, errcode.WithMsg(name+" 必须是正整数"))
		return 0, false
	}
	return uint(n), true
}

// assetUID 取当前登录用户 id。
func assetUID(c *gin.Context) uint {
	return templateUID(c)
}

// assetBindFail 统一把绑定错误转成 A0100。
func assetBindFail(c *gin.Context) {
	response.Fail(c, errcode.A0100, errcode.WithMsg("请求参数格式不正确"))
}
