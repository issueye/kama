package crud

import (
	"encoding/json"
	"io"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	adminHdl "kama/backend/pkg/adminserver/handler"
	adminSvc "kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/response"
)

// Handler 是标准 RESTful HTTP 语义的泛型处理器
type Handler[T any] struct {
	service IService[T]
}

// NewHandler 创建泛型处理器实例
func NewHandler[T any](svc IService[T]) *Handler[T] {
	return &Handler[T]{service: svc}
}

// Service 返回绑定的泛型服务
func (h *Handler[T]) Service() IService[T] {
	return h.service
}

// List 分页查询记录列表
// 支持入参：page, pageSize, keyword, status, sort 及任意业务扩展查询参数
func (h *Handler[T]) List(c *gin.Context) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	pageSize, _ := strconv.Atoi(c.DefaultQuery("pageSize", "20"))
	keyword := c.Query("keyword")
	sort := c.Query("sort")

	var status *int
	if sStr := c.Query("status"); sStr != "" {
		if sVal, err := strconv.Atoi(sStr); err == nil {
			status = &sVal
		}
	}

	// 收集额外的业务过滤参数
	filters := make(map[string]any)
	for k, v := range c.Request.URL.Query() {
		switch k {
		case "page", "pageSize", "keyword", "status", "sort":
			continue
		default:
			if len(v) > 0 && v[0] != "" {
				filters[k] = v[0]
			}
		}
	}

	req := ListRequest{
		Page:     page,
		PageSize: pageSize,
		Keyword:  keyword,
		Status:   status,
		Sort:     sort,
		Filters:  filters,
	}

	res, err := h.service.List(c.Request.Context(), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Get 提取路径参数 :id 查询记录详情
func (h *Handler[T]) Get(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.FailErr(c, adminSvc.ParamErr(adminSvc.FieldError{Field: "id", Message: "id 不能为空"}))
		return
	}

	item, err := h.service.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, item)
}

// Create 绑定 JSON 请求体并调用业务服务创建新记录，成功返回 201 Created
func (h *Handler[T]) Create(c *gin.Context) {
	var item T
	if err := adminHdl.BindJSON(c, &item); err != nil {
		response.FailErr(c, err)
		return
	}

	if err := h.service.Create(c.Request.Context(), &item); err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, item)
}

// Update 提取路径参数 :id 并绑定 JSON 请求体更新记录
func (h *Handler[T]) Update(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.FailErr(c, adminSvc.ParamErr(adminSvc.FieldError{Field: "id", Message: "id 不能为空"}))
		return
	}

	var item T
	if err := adminHdl.BindJSON(c, &item); err != nil {
		response.FailErr(c, err)
		return
	}

	if err := h.service.Update(c.Request.Context(), id, &item); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, item)
}

// Delete 提取路径参数 :id 并删除记录
func (h *Handler[T]) Delete(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.FailErr(c, adminSvc.ParamErr(adminSvc.FieldError{Field: "id", Message: "id 不能为空"}))
		return
	}

	if err := h.service.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// BatchDelete 解析请求体中的 ids 数组批量删除记录
// 兼容 {"ids": ["1", "2"]} 与 ["1", "2"] 两种常见请求体结构
func (h *Handler[T]) BatchDelete(c *gin.Context) {
	bodyBytes, err := io.ReadAll(c.Request.Body)
	if err != nil || len(bodyBytes) == 0 {
		response.FailErr(c, adminSvc.ParamErr(adminSvc.FieldError{Field: "ids", Message: "请求体不能为空"}))
		return
	}

	var ids []string
	var objReq struct {
		IDs []string `json:"ids"`
	}

	if err := json.Unmarshal(bodyBytes, &objReq); err == nil && len(objReq.IDs) > 0 {
		ids = objReq.IDs
	} else if err := json.Unmarshal(bodyBytes, &ids); err != nil || len(ids) == 0 {
		response.FailErr(c, adminSvc.ParamErr(adminSvc.FieldError{Field: "ids", Message: "ids 列表不能为空"}))
		return
	}

	if err := h.service.BatchDelete(c.Request.Context(), ids); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// UpdateStatus 提取路径参数 :id 并更新状态字段
func (h *Handler[T]) UpdateStatus(c *gin.Context) {
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		response.FailErr(c, adminSvc.ParamErr(adminSvc.FieldError{Field: "id", Message: "id 不能为空"}))
		return
	}

	var req struct {
		Status *int `json:"status"`
	}
	if err := adminHdl.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	if req.Status == nil {
		response.FailErr(c, adminSvc.ParamErr(adminSvc.FieldError{Field: "status", Message: "status 不能为空"}))
		return
	}

	if err := h.service.UpdateStatus(c.Request.Context(), id, *req.Status); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}
