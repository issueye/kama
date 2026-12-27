package handler

import (
	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

// DictHandler 承载 DOC-04 §3.17 的字典接口（#90~#98）。
type DictHandler struct{ dicts *service.DictService }

func NewDictHandler(dicts *service.DictService) *DictHandler { return &DictHandler{dicts: dicts} }

// dictTypeListQuery 是 GET /api/dicts/types 的 query 形态（字段显式列出，同 userListQuery）。
type dictTypeListQuery struct {
	Page     int    `form:"page"`
	PageSize int    `form:"pageSize"`
	Sort     string `form:"sort"`
	Keyword  string `form:"keyword"`
	Status   *int   `form:"status"`
}

// ListTypes 分页查询字典类型（#90）。
func (h *DictHandler) ListTypes(c *gin.Context) {
	var q dictTypeListQuery
	if err := bindQuery(c, &q); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.dicts.ListTypes(c.Request.Context(), &service.DictTypeListQuery{
		Page:    pagex.Page{Page: q.Page, PageSize: q.PageSize, Sort: q.Sort},
		Keyword: q.Keyword,
		Status:  q.Status,
	})
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// CreateType 新增字典类型（#91），code 重复返回 B0532。
func (h *DictHandler) CreateType(c *gin.Context) {
	var req service.CreateDictTypeReq
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.dicts.CreateType(c.Request.Context(), &req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}

// UpdateType 修改字典类型（#92），请求体不含 code。
func (h *DictHandler) UpdateType(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.UpdateDictTypeReq
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.dicts.UpdateType(c.Request.Context(), id, &req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// DeleteType 删除字典类型（#93），级联软删其数据项。
func (h *DictHandler) DeleteType(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := h.dicts.DeleteType(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// ListData 某类型的全部数据项（#94，?type=code）。
func (h *DictHandler) ListData(c *gin.Context) {
	items, err := h.dicts.ListData(c.Request.Context(), c.Query("type"))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"items": items})
}

// CreateData 新增数据项（#95）。
func (h *DictHandler) CreateData(c *gin.Context) {
	var req service.CreateDictDataReq
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.dicts.CreateData(c.Request.Context(), &req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}

// UpdateData 修改数据项（#96）。
func (h *DictHandler) UpdateData(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.UpdateDictDataReq
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.dicts.UpdateData(c.Request.Context(), id, &req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// DeleteData 删除数据项（#97）。
func (h *DictHandler) DeleteData(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := h.dicts.DeleteData(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// DataOptions 业务下拉取数（#98，登录即可），仅返回启用项 label/value。
func (h *DictHandler) DataOptions(c *gin.Context) {
	items, err := h.dicts.DataOptions(c.Request.Context(), c.Query("type"))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"items": items})
}
