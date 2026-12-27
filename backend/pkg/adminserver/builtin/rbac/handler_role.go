package rbac

import (
	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

// RoleHandler 承载角色管理 HTTP 接口。
type RoleHandler struct {
	roles *RoleService
}

func NewRoleHandler(roles *RoleService) *RoleHandler {
	return &RoleHandler{roles: roles}
}

type listRoleReq struct {
	pagex.Page
	Code   string `form:"code"`
	Name   string `form:"name"`
	Status *int   `form:"status"`
}

func (h *RoleHandler) List(c *gin.Context) {
	var req listRoleReq
	if err := handler.BindQuery(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	req.Normalize()
	resp, err := h.roles.List(c.Request.Context(), req.Page, req.Code, req.Name, req.Status)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *RoleHandler) Options(c *gin.Context) {
	resp, err := h.roles.Options(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *RoleHandler) Create(c *gin.Context) {
	var req SaveRoleReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.roles.Create(c.Request.Context(), &req, handler.CurrentUsername(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}

func (h *RoleHandler) Update(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	var req SaveRoleReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.roles.Update(c.Request.Context(), id, &req, handler.CurrentUsername(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *RoleHandler) Delete(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	if err := h.roles.Delete(c.Request.Context(), id, handler.CurrentUsername(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

func (h *RoleHandler) Permissions(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	resp, err := h.roles.Permissions(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	// 出参固定为对象 `{"permissionIds":[...]}`：框架内置角色页与各宿主角色页都按
	// permissionIds 回填授权树；回裸数组会让回填恒为空，而"全量授权（未列出即撤销）"
	// 的语义下，空集回填再保存等于清空该角色的权限。
	response.OK(c, gin.H{"permissionIds": resp})
}

func (h *RoleHandler) Grant(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	var req RoleGrantReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	if err := h.roles.Grant(c.Request.Context(), id, &req, handler.CurrentUsername(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}
