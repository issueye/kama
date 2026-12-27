package handler

import (
	"github.com/gin-gonic/gin"

	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
	"license/internal/service"
)

// CustomerHandler 承载客户管理接口：列表 / 详情 / 新建 / 修改 / 删除 / 签发下拉。
type CustomerHandler struct{ customers *service.CustomerService }

func NewCustomerHandler(customers *service.CustomerService) *CustomerHandler {
	return &CustomerHandler{customers: customers}
}

// listCustomerReq 对应 GET /api/customers 的 query。
type listCustomerReq struct {
	pagex.Page
	Keyword string `form:"keyword"`
}

func (h *CustomerHandler) List(c *gin.Context) {
	var req listCustomerReq
	if err := bindQuery(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	req.Normalize()
	resp, err := h.customers.List(c.Request.Context(), req.Page, req.Keyword)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *CustomerHandler) Get(c *gin.Context) {
	id, ok := pathUintID(c)
	if !ok {
		return
	}
	resp, err := h.customers.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *CustomerHandler) Create(c *gin.Context) {
	var req service.CustomerReq
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.customers.Create(c.Request.Context(), req, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}

func (h *CustomerHandler) Update(c *gin.Context) {
	id, ok := pathUintID(c)
	if !ok {
		return
	}
	var req service.CustomerReq
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.customers.Update(c.Request.Context(), id, req, currentUsername(c), currentClientIP(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *CustomerHandler) Delete(c *gin.Context) {
	id, ok := pathUintID(c)
	if !ok {
		return
	}
	if err := h.customers.Delete(c.Request.Context(), id, currentUsername(c), currentClientIP(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

// Options 客户简表（签发下拉，仅需登录）。
func (h *CustomerHandler) Options(c *gin.Context) {
	resp, err := h.customers.Options(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}
