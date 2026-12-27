package rbac

import (
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/response"
)

// PermissionHandler 承载权限管理 HTTP 接口。
type PermissionHandler struct {
	perms *PermissionService
}

func NewPermissionHandler(perms *PermissionService) *PermissionHandler {
	return &PermissionHandler{perms: perms}
}

// Tree 返回完整权限树（含 action），serviceId 缺省表示全部。
func (h *PermissionHandler) Tree(c *gin.Context) {
	var serviceID *uint
	if raw := strings.TrimSpace(c.Query("serviceId")); raw != "" {
		n, err := strconv.ParseUint(raw, 10, 32)
		if err != nil {
			response.FailErr(c, service.ParamErr(service.FieldError{Field: "serviceId", Message: "serviceId 必须为非负整数"}))
			return
		}
		value := uint(n)
		serviceID = &value
	}
	resp, err := h.perms.Tree(c.Request.Context(), serviceID)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Create 新增权限节点。
func (h *PermissionHandler) Create(c *gin.Context) {
	var req SavePermissionReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.perms.Create(c.Request.Context(), &req, handler.CurrentUsername(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}

// Update 修改权限节点。
func (h *PermissionHandler) Update(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	var req SavePermissionReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.perms.Update(c.Request.Context(), id, &req, handler.CurrentUsername(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Delete 删除权限节点。
func (h *PermissionHandler) Delete(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	if err := h.perms.Delete(c.Request.Context(), id, handler.CurrentUsername(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}
