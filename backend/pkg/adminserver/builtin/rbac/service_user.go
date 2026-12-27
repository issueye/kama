package rbac

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/hashx"
	"kama/backend/pkg/pagex"
)

// RoleBrief 是角色的精简视图（用户列表内嵌）。
type RoleBrief struct {
	ID   uint   `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}

// RoleOption 是角色下拉项（用户表单用，仅需登录）。
type RoleOption struct {
	ID   uint   `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}

// UserView 是用户出参视图：绝不包含口令摘要。
type UserView struct {
	ID          uint        `json:"id"`
	Username    string      `json:"username"`
	Nickname    string      `json:"nickname"`
	Email       string      `json:"email"`
	Phone       string      `json:"phone"`
	Avatar      string      `json:"avatar"`
	DeptID      uint        `json:"deptId"`
	Status      int         `json:"status"`
	Remark      string      `json:"remark"`
	Roles       []RoleBrief `json:"roles"`
	LastLoginAt *time.Time  `json:"lastLoginAt"`
	CreatedAt   time.Time   `json:"createdAt"`
	UpdatedAt   time.Time   `json:"updatedAt"`
}

// UserService 负责用户管理与角色分配。
type UserService struct {
	users    *UserRepo
	roles    *RoleRepo
	perms    *PermCache
	audit    service.AuditLogger
	orgUnits UserOrgUnitValidator
}

func NewUserService(users *UserRepo, roles *RoleRepo, perms *PermCache, audit service.AuditLogger, orgUnits ...UserOrgUnitValidator) *UserService {
	var validator UserOrgUnitValidator
	if len(orgUnits) > 0 {
		validator = orgUnits[0]
	}
	return &UserService{users: users, roles: roles, perms: perms, audit: audit, orgUnits: validator}
}

// CreateUserReq 对应 POST /api/users。
type CreateUserReq struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Nickname string `json:"nickname"`
	Email    string `json:"email"`
	Phone    string `json:"phone"`
	DeptID   uint   `json:"deptId"`
	Status   *int   `json:"status"`
	Remark   string `json:"remark"`
	RoleIDs  []uint `json:"roleIds"`
}

// UpdateUserReq 对应 PUT /api/users/{id}（不含口令）。
type UpdateUserReq struct {
	Nickname string `json:"nickname"`
	Email    string `json:"email"`
	Phone    string `json:"phone"`
	DeptID   uint   `json:"deptId"`
	Status   *int   `json:"status"`
	Remark   string `json:"remark"`
	RoleIDs  []uint `json:"roleIds"`
}

// List 分页查询用户。
func (s *UserService) List(ctx context.Context, p pagex.Page, username, nickname string, status *int, roleID, deptID uint) (*pagex.PageResult[UserView], error) {
	users, total, err := s.users.List(ctx, p, username, nickname, status, roleID, deptID)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	views := make([]UserView, 0, len(users))
	for i := range users {
		u := users[i]
		briefs, err := s.users.ListRoleBriefByUserID(ctx, u.ID)
		if err != nil {
			return nil, service.Unexpected(err)
		}
		views = append(views, ToUserView(u, briefs))
	}
	return &pagex.PageResult[UserView]{List: views, Total: total, Page: p.Page, PageSize: p.PageSize}, nil
}

func (s *UserService) Get(ctx context.Context, id uint) (*UserView, error) {
	user, err := s.users.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", id); hit {
			return nil, biz
		}
		return nil, service.Unexpected(err)
	}
	briefs, err := s.users.ListRoleBriefByUserID(ctx, user.ID)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	v := ToUserView(*user, briefs)
	return &v, nil
}

// Create 新建用户。
func (s *UserService) Create(ctx context.Context, req *CreateUserReq, operator string) (*UserView, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	username, fieldErr := service.NormalizeUsername(req.Username)
	if fieldErr != nil {
		return nil, service.ParamErr(*fieldErr)
	}
	var fields []service.FieldError
	if reason := service.PasswordWeakness(req.Password); reason != "" {
		fields = append(fields, service.FieldError{Field: "password", Message: reason})
	}
	if len(req.RoleIDs) == 0 {
		fields = append(fields, service.FieldError{Field: "roleIds", Message: "至少分配一个角色"})
	}
	if status := req.Status; status != nil && *status != entity.StatusDisabled && *status != entity.StatusEnabled {
		fields = append(fields, service.FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	if len(fields) > 0 {
		return nil, service.ParamErr(fields...)
	}
	if err := s.assertRolesExist(ctx, req.RoleIDs); err != nil {
		return nil, err
	}
	if err := s.assertDeptExists(ctx, req.DeptID); err != nil {
		return nil, err
	}

	dup, err := s.users.CountByUsername(ctx, username, 0)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	if dup > 0 {
		return nil, errcode.New(errcode.A0420)
	}

	hash, err := hashx.Hash(req.Password)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	status := entity.StatusEnabled
	if req.Status != nil {
		status = *req.Status
	}
	user := &entity.SysUser{
		Username: username,
		Password: hash,
		Nickname: strings.TrimSpace(req.Nickname),
		Email:    strings.TrimSpace(req.Email),
		Phone:    strings.TrimSpace(req.Phone),
		DeptID:   req.DeptID,
		Remark:   strings.TrimSpace(req.Remark),
		Status:   status,
	}
	if err := s.users.Create(ctx, user, req.RoleIDs); err != nil {
		if errors.Is(err, repository.ErrDuplicate) {
			return nil, errcode.New(errcode.A0420)
		}
		return nil, service.Unexpected(err)
	}
	service.AuditLog(ctx, s.audit, operator, service.ActUserCreate, "创建用户 "+username, "")
	v, err := s.Get(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	return v, nil
}

// Update 编辑用户（昵称/邮箱/电话/状态/备注/角色）。
func (s *UserService) Update(ctx context.Context, id uint, req *UpdateUserReq, operator string) (*UserView, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	user, err := s.users.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", id); hit {
			return nil, biz
		}
		return nil, service.Unexpected(err)
	}
	if status := req.Status; status != nil && *status != entity.StatusDisabled && *status != entity.StatusEnabled {
		return nil, service.ParamErr(service.FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	if user.ID == entity.SuperAdminID && req.Status != nil && *req.Status == entity.StatusDisabled {
		return nil, errcode.New(errcode.A0421, errcode.WithMsg("内置管理员账号不允许禁用"))
	}
	if err := s.assertRolesExist(ctx, req.RoleIDs); err != nil {
		return nil, err
	}
	if err := s.assertDeptExists(ctx, req.DeptID); err != nil {
		return nil, err
	}

	fieldsMap := map[string]any{
		"nickname": strings.TrimSpace(req.Nickname),
		"email":    strings.TrimSpace(req.Email),
		"phone":    strings.TrimSpace(req.Phone),
		"dept_id":  req.DeptID,
		"remark":   strings.TrimSpace(req.Remark),
	}
	if req.Status != nil {
		fieldsMap["status"] = *req.Status
	}
	if err := s.users.Update(ctx, id, fieldsMap); err != nil {
		return nil, service.Unexpected(err)
	}
	if err := s.users.AssignRoles(ctx, id, req.RoleIDs); err != nil {
		return nil, service.Unexpected(err)
	}
	s.perms.InvalidateUser(id)
	service.AuditLog(ctx, s.audit, operator, service.ActUserUpdate, "更新用户 "+user.Username, "")
	return s.Get(ctx, id)
}

// UpdateStatus 启停用户；内置管理员不可禁用。
func (s *UserService) UpdateStatus(ctx context.Context, id uint, status int, operator string) error {
	if status != entity.StatusDisabled && status != entity.StatusEnabled {
		return service.ParamErr(service.FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	user, err := s.users.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", id); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	if user.ID == entity.SuperAdminID && status == entity.StatusDisabled {
		return errcode.New(errcode.A0421, errcode.WithMsg("内置管理员账号不允许禁用"))
	}
	if err := s.users.Update(ctx, id, map[string]any{"status": status}); err != nil {
		return service.Unexpected(err)
	}
	s.perms.InvalidateUser(id)
	verb := "启用"
	if status == entity.StatusDisabled {
		verb = "禁用"
	}
	service.AuditLog(ctx, s.audit, operator, service.ActUserStatus, verb+"用户 "+user.Username, "")
	return nil
}

// ResetPassword 管理员重置口令。
func (s *UserService) ResetPassword(ctx context.Context, id uint, password string, operator string) error {
	if reason := service.PasswordWeakness(password); reason != "" {
		return service.ParamErr(service.FieldError{Field: "password", Message: reason})
	}
	user, err := s.users.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", id); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	hash, err := hashx.Hash(password)
	if err != nil {
		return service.Unexpected(err)
	}
	if err := s.users.UpdatePassword(ctx, id, hash); err != nil {
		return service.Unexpected(err)
	}
	s.perms.InvalidateUser(id)
	service.AuditLog(ctx, s.audit, operator, service.ActUserResetPwd, "重置用户 "+user.Username+" 的口令", "")
	return nil
}

// AssignRoles 全量分配角色（独立子接口）。
func (s *UserService) AssignRoles(ctx context.Context, id uint, roleIDs []uint, operator string) error {
	if len(roleIDs) == 0 {
		return service.ParamErr(service.FieldError{Field: "roleIds", Message: "至少分配一个角色"})
	}
	user, err := s.users.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", id); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	if err := s.assertRolesExist(ctx, roleIDs); err != nil {
		return err
	}
	if err := s.users.AssignRoles(ctx, id, roleIDs); err != nil {
		return service.Unexpected(err)
	}
	s.perms.InvalidateUser(id)
	service.AuditLog(ctx, s.audit, operator, service.ActUserAssignRole, "调整用户 "+user.Username+" 的角色", "")
	return nil
}

// Delete 删除用户；内置管理员与本人不可删。
func (s *UserService) Delete(ctx context.Context, id uint, operatorID uint, operator string) error {
	if id == operatorID {
		return errcode.New(errcode.A0421, errcode.WithMsg("不能删除当前登录账号"))
	}
	user, err := s.users.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", id); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	if user.ID == entity.SuperAdminID {
		return errcode.New(errcode.A0421, errcode.WithMsg("内置管理员账号不允许删除"))
	}
	if err := s.users.Delete(ctx, id); err != nil {
		return service.Unexpected(err)
	}
	s.perms.InvalidateUser(id)
	service.AuditLog(ctx, s.audit, operator, service.ActUserDelete, "删除用户 "+user.Username, "")
	return nil
}

func (s *UserService) assertDeptExists(ctx context.Context, deptID uint) error {
	if deptID == 0 {
		return nil
	}
	if s.orgUnits == nil {
		return service.ParamErr(service.FieldError{Field: "deptId", Message: "当前宿主未注册组织单元校验器"})
	}
	exists, err := s.orgUnits.UserOrgUnitExists(ctx, deptID)
	if err != nil {
		return service.Unexpected(err)
	}
	if !exists {
		return service.ParamErr(service.FieldError{Field: "deptId", Message: "部门不存在"})
	}
	return nil
}

func (s *UserService) assertRolesExist(ctx context.Context, roleIDs []uint) error {
	for _, rid := range roleIDs {
		if _, err := s.roles.FindByID(ctx, rid); err != nil {
			if errors.Is(err, repository.ErrNotFound) {
				return service.ParamErr(service.FieldError{Field: "roleIds", Message: "角色不存在: " + strconv.FormatUint(uint64(rid), 10)})
			}
			return service.Unexpected(err)
		}
	}
	return nil
}

// ToUserView 组装用户出参视图。
func ToUserView(u entity.SysUser, roles []entity.SysRole) UserView {
	briefs := make([]RoleBrief, 0, len(roles))
	for _, r := range roles {
		briefs = append(briefs, RoleBrief{ID: r.ID, Code: r.Code, Name: r.Name})
	}
	return UserView{
		ID: u.ID, Username: u.Username, Nickname: u.Nickname,
		Email: u.Email, Phone: u.Phone, Avatar: u.Avatar, DeptID: u.DeptID,
		Status: u.Status, Remark: u.Remark, Roles: briefs,
		LastLoginAt: u.LastLoginAt, CreatedAt: u.CreatedAt, UpdatedAt: u.UpdatedAt,
	}
}
