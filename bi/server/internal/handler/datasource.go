// Package handler 只做 HTTP 语义：绑定/校验 → 调 service → response（DOC-02 §2.1）。
package handler

import (
	"strconv"

	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

type DataSourceHandler struct {
	svc *service.DataSourceService
}

func NewDataSourceHandler(svc *service.DataSourceService) *DataSourceHandler {
	return &DataSourceHandler{svc: svc}
}

type dataSourceListQuery struct {
	pagex.Page
	Name    string `form:"name"`
	Keyword string `form:"keyword"`
	Type    string `form:"type"`
	Status  string `form:"status"`
}

// List GET /api/datasources
func (h *DataSourceHandler) List(c *gin.Context) {
	var q dataSourceListQuery
	if err := c.ShouldBindQuery(&q); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	svcQ := service.DataSourceQuery{Keyword: firstNonEmpty(q.Keyword, q.Name), Type: q.Type, Page: q.Page}
	if s, ok := parseStatus(q.Status); ok {
		svcQ.Status = &s
	}
	res, err := h.svc.Page(c.Request.Context(), svcQ)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Options GET /api/datasources/options
func (h *DataSourceHandler) Options(c *gin.Context) {
	list, err := h.svc.Options(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, list)
}

// Detail GET /api/datasources/{id}
func (h *DataSourceHandler) Detail(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	res, err := h.svc.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Create POST /api/datasources
func (h *DataSourceHandler) Create(c *gin.Context) {
	var req service.DataSourceReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	res, err := h.svc.Create(c.Request.Context(), currentUID(c), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, res)
}

// Update PUT /api/datasources/{id}
func (h *DataSourceHandler) Update(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.DataSourceReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	res, err := h.svc.Update(c.Request.Context(), id, req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Delete DELETE /api/datasources/{id}
func (h *DataSourceHandler) Delete(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := h.svc.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// SetStatus PUT /api/datasources/{id}/status
func (h *DataSourceHandler) SetStatus(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var body struct {
		Status int `json:"status"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	if err := h.svc.SetStatus(c.Request.Context(), id, body.Status); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"id": id, "status": body.Status})
}

// Test POST /api/datasources/test —— 未保存表单测试；连接失败返回 200 + success=false。
func (h *DataSourceHandler) Test(c *gin.Context) {
	var req service.DataSourceReq
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errcode.A0100)
		return
	}
	res, err := h.svc.Test(c.Request.Context(), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// TestSaved POST /api/datasources/{id}/test —— 已存数据源测试（复用库中口令）。
func (h *DataSourceHandler) TestSaved(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.DataSourceReq
	_ = c.ShouldBindJSON(&req) // 允许空体
	req.ID = &id
	res, err := h.svc.Test(c.Request.Context(), req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, res)
}

// Tables GET /api/datasources/{id}/tables
func (h *DataSourceHandler) Tables(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	tables, err := h.svc.Tables(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"tables": tables})
}

// pathID（{id} 路径参数解析）复用 handler/auth.go 的全包统一实现，避免两套 A0100 出参形状。

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func parseStatus(s string) (int, bool) {
	if s == "" {
		return 0, false
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return 0, false
	}
	return n, true
}

// parseUint 解析可选数字查询参数（如 datasourceId）。
func parseUint(s string) (uint, error) {
	n, err := strconv.ParseUint(s, 10, 64)
	if err != nil {
		return 0, err
	}
	return uint(n), nil
}
