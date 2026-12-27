package handler

import (
	"strings"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
	"license/internal/service"
)

// ProductHandler 承载产品管理接口：列表 / 详情 / 导入 / 替换 / 启停 / 删除 / 签发下拉。
type ProductHandler struct{ products *service.ProductService }

func NewProductHandler(products *service.ProductService) *ProductHandler {
	return &ProductHandler{products: products}
}

// listProductReq 对应 GET /api/products 的 query。
type listProductReq struct {
	pagex.Page
	Keyword string `form:"keyword"`
	Status  string `form:"status"`
}

func (h *ProductHandler) List(c *gin.Context) {
	var req listProductReq
	if err := bindQuery(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	req.Normalize()
	resp, err := h.products.List(c.Request.Context(), req.Page, req.Keyword, req.Status)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Get 产品详情（含解析后的完整注册文件）。
func (h *ProductHandler) Get(c *gin.Context) {
	id, ok := pathUintID(c)
	if !ok {
		return
	}
	resp, err := h.products.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Import 导入注册文件创建产品；同编码已存在时按字段错误提示改用替换。
func (h *ProductHandler) Import(c *gin.Context) {
	req, ok := bindImportReq(c)
	if !ok {
		return
	}
	view, created, err := h.products.Import(c.Request.Context(), req, "", currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, gin.H{"product": view, "created": created})
}

// Replace 替换指定产品的注册文件。
func (h *ProductHandler) Replace(c *gin.Context) {
	id, ok := pathUintID(c)
	if !ok {
		return
	}
	var body service.ImportProductReq
	if err := bindJSON(c, &body); err != nil {
		response.FailErr(c, err)
		return
	}
	data, ok := registryBytes(c, body)
	if !ok {
		return
	}
	view, err := h.products.Replace(c.Request.Context(), id, data, body.Remark, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"product": view, "created": false})
}

// SetStatus 启用 / 停用产品。
func (h *ProductHandler) SetStatus(c *gin.Context) {
	id, ok := pathUintID(c)
	if !ok {
		return
	}
	var req struct {
		Status string `json:"status"`
	}
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.products.SetStatus(c.Request.Context(), id, req.Status, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *ProductHandler) Delete(c *gin.Context) {
	id, ok := pathUintID(c)
	if !ok {
		return
	}
	if err := h.products.Delete(c.Request.Context(), id, currentUsername(c), currentClientIP(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// Options 全部产品简表（含停用，带注册文件；仅需登录）。
func (h *ProductHandler) Options(c *gin.Context) {
	resp, err := h.products.Options(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// bindImportReq 绑定导入请求并解析出注册文件字节。
func bindImportReq(c *gin.Context) ([]byte, bool) {
	var body service.ImportProductReq
	if err := bindJSON(c, &body); err != nil {
		response.FailErr(c, err)
		return nil, false
	}
	return registryBytes(c, body)
}

// registryBytes 从 content（原始文本）或 registry（对象）二选一取出注册文件字节。
func registryBytes(c *gin.Context, body service.ImportProductReq) ([]byte, bool) {
	if len(body.Registry) > 0 {
		return []byte(body.Registry), true
	}
	if content := strings.TrimSpace(body.Content); content != "" {
		return []byte(content), true
	}
	response.FailErr(c, service.ParamErr(service.FieldError{Field: "content", Message: "请粘贴注册文件 JSON 内容"}))
	return nil, false
}
