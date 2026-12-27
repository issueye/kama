package rbac

import (
	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/handler"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/response"
)

// UserHandler 承载用户管理 HTTP 接口。
type UserHandler struct {
	users *UserService
}

func NewUserHandler(users *UserService) *UserHandler {
	return &UserHandler{users: users}
}

type listUserReq struct {
	pagex.Page
	Username string `form:"username"`
	Nickname string `form:"nickname"`
	Status   *int   `form:"status"`
	RoleID   uint   `form:"roleId"`
	DeptID   uint   `form:"deptId"`
}

func (h *UserHandler) List(c *gin.Context) {
	var req listUserReq
	if err := handler.BindQuery(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	req.Normalize()
	resp, err := h.users.List(c.Request.Context(), req.Page, req.Username, req.Nickname, req.Status, req.RoleID, req.DeptID)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *UserHandler) Get(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	resp, err := h.users.Get(c.Request.Context(), id)
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *UserHandler) Create(c *gin.Context) {
	var req CreateUserReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.users.Create(c.Request.Context(), &req, handler.CurrentUsername(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.Created(c, resp)
}

func (h *UserHandler) Update(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	var req UpdateUserReq
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	resp, err := h.users.Update(c.Request.Context(), id, &req, handler.CurrentUsername(c))
	if err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, resp)
}

func (h *UserHandler) UpdateStatus(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	var req struct {
		Status int `json:"status"`
	}
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	if err := h.users.UpdateStatus(c.Request.Context(), id, req.Status, handler.CurrentUsername(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

func (h *UserHandler) ResetPassword(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	var req struct {
		Password string `json:"password"`
	}
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	if err := h.users.ResetPassword(c.Request.Context(), id, req.Password, handler.CurrentUsername(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

func (h *UserHandler) AssignRoles(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	var req struct {
		RoleIDs []uint `json:"roleIds"`
	}
	if err := handler.BindJSON(c, &req); err != nil {
		response.FailErr(c, err)
		return
	}
	if err := h.users.AssignRoles(c.Request.Context(), id, req.RoleIDs, handler.CurrentUsername(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}

func (h *UserHandler) Delete(c *gin.Context) {
	id, ok := handler.PathID(c)
	if !ok {
		return
	}
	curUID, _ := handler.CurrentUserUID(c)
	if err := h.users.Delete(c.Request.Context(), id, curUID, handler.CurrentUsername(c)); err != nil {
		response.FailErr(c, err)
		return
	}
	response.OK(c, nil)
}
