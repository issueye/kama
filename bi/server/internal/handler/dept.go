package handler

import (
	"github.com/gin-gonic/gin"

	"bi/internal/service"
	"kama/backend/pkg/response"
)

// DeptHandler 承载 DOC-04 §3.18 的部门接口（#85~#89）。
type DeptHandler struct{ depts *service.DeptService }

func NewDeptHandler(depts *service.DeptService) *DeptHandler { return &DeptHandler{depts: depts} }

// Tree 部门树（#85，含禁用节点，管理视图）。
func (h *DeptHandler) Tree(c *gin.Context) {
	resp, err := h.depts.Tree(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Options 部门下拉（#89，登录即可），仅启用节点，带全路径名。
func (h *DeptHandler) Options(c *gin.Context) {
	resp, err := h.depts.Options(c.Request.Context())
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, gin.H{"items": resp})
}

// Create 新增部门（#86），parentId=0 为根。
func (h *DeptHandler) Create(c *gin.Context) {
	var req service.DeptPayload
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.depts.Create(c.Request.Context(), &req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}

// Update 修改部门（#87），parentId 不可指向自身或后代（B0531）。
func (h *DeptHandler) Update(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req service.DeptPayload
	if err := bindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.depts.Update(c.Request.Context(), id, &req)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

// Delete 删除部门（#88）：有子部门 B0529 / 有用户 B0530。
func (h *DeptHandler) Delete(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := h.depts.Delete(c.Request.Context(), id); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}
