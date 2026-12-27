package rbac

import (
	"context"
	"errors"
	"strings"

	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
)

// RoleView 是角色列表项：角色定义 + 引用该角色的用户数。
type RoleView struct {
	entity.SysRole
	UserCount int64 `json:"userCount"`
}

// RoleService 负责角色 CRUD 与授权。
type RoleService struct {
	roles *RoleRepo
	perms *PermissionRepo
	cache *PermCache
	audit service.AuditLogger
}

func NewRoleService(roles *RoleRepo, perms *PermissionRepo, cache *PermCache, audit service.AuditLogger) *RoleService {
	return &RoleService{roles: roles, perms: perms, cache: cache, audit: audit}
}

// SaveRoleReq 同时服务 POST/PUT /api/roles。
type SaveRoleReq struct {
	Code          string `json:"code"`
	Name          string `json:"name"`
	Remark        string `json:"remark"`
	Status        *int   `json:"status"`
	Sort          int    `json:"sort"`
	PermissionIDs []uint `json:"permissionIds,omitempty"`
}

// RoleGrantReq 对应 PUT /api/roles/{id}/permissions。
type RoleGrantReq struct {
	PermissionIDs []uint `json:"permissionIds"`
}

// List 分页查询角色。
func (s *RoleService) List(ctx context.Context, p pagex.Page, code, name string, status *int) (*pagex.PageResult[RoleView], error) {
	roles, total, err := s.roles.List(ctx, p, code, name, status)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	views := make([]RoleView, 0, len(roles))
	for i := range roles {
		count, err := s.roles.CountUsers(ctx, roles[i].ID)
		if err != nil {
			return nil, service.Unexpected(err)
		}
		views = append(views, RoleView{SysRole: roles[i], UserCount: count})
	}
	return &pagex.PageResult[RoleView]{List: views, Total: total, Page: p.Page, PageSize: p.PageSize}, nil
}

// Options 返回角色下拉项。
func (s *RoleService) Options(ctx context.Context) ([]RoleOption, error) {
	roles, err := s.roles.ListAll(ctx)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	out := make([]RoleOption, 0, len(roles))
	for _, r := range roles {
		out = append(out, RoleOption{ID: r.ID, Code: r.Code, Name: r.Name})
	}
	return out, nil
}

// Create 新建角色。
func (s *RoleService) Create(ctx context.Context, req *SaveRoleReq, operator string) (*RoleView, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	role, fields := normalizeRole(req)
	if len(fields) > 0 {
		return nil, service.ParamErr(fields...)
	}
	if err := s.assertPermsExist(ctx, req.PermissionIDs); err != nil {
		return nil, err
	}

	dup, err := s.roles.CountByCode(ctx, role.Code, 0)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	if dup > 0 {
		return nil, errcode.New(errcode.A0440, errcode.WithMsg("角色编码 "+role.Code+" 已存在"))
	}

	if err := s.roles.Create(ctx, role); err != nil {
		if errors.Is(err, repository.ErrDuplicate) {
			return nil, errcode.New(errcode.A0440, errcode.WithMsg("角色编码 "+role.Code+" 已存在"))
		}
		return nil, service.Unexpected(err)
	}
	if len(req.PermissionIDs) > 0 {
		if err := s.perms.GrantPermissions(ctx, role.ID, req.PermissionIDs); err != nil {
			return nil, service.Unexpected(err)
		}
	}
	s.cache.InvalidateAll()
	service.AuditLog(ctx, s.audit, operator, service.ActRoleCreate, "创建角色 "+role.Name+" ("+role.Code+")", "")
	return &RoleView{SysRole: *role, UserCount: 0}, nil
}

// Update 更新角色。内置角色禁止修改 code 与 status。
func (s *RoleService) Update(ctx context.Context, id uint, req *SaveRoleReq, operator string) (*RoleView, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	role, err := s.roles.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "角色", id); hit {
			return nil, biz
		}
		return nil, service.Unexpected(err)
	}

	name := strings.TrimSpace(req.Name)
	if name == "" || len([]rune(name)) > 64 {
		return nil, service.ParamErr(service.FieldError{Field: "name", Message: "角色名称须为 1-64 字符"})
	}
	if role.Builtin && req.Code != "" && req.Code != role.Code {
		return nil, errcode.New(errcode.A0422, errcode.WithMsg("内置角色不允许修改角色编码"))
	}
	if role.Builtin && req.Status != nil && *req.Status == entity.StatusDisabled {
		return nil, errcode.New(errcode.A0422, errcode.WithMsg("内置角色不允许禁用"))
	}

	fieldsMap := map[string]any{
		"name":   name,
		"remark": strings.TrimSpace(req.Remark),
		"sort":   req.Sort,
	}
	if req.Status != nil {
		if *req.Status != entity.StatusDisabled && *req.Status != entity.StatusEnabled {
			return nil, service.ParamErr(service.FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
		}
		fieldsMap["status"] = *req.Status
	}
	if !role.Builtin && req.Code != "" {
		code := strings.TrimSpace(req.Code)
		dup, err := s.roles.CountByCode(ctx, code, id)
		if err != nil {
			return nil, service.Unexpected(err)
		}
		if dup > 0 {
			return nil, errcode.New(errcode.A0440, errcode.WithMsg("角色编码 "+code+" 已存在"))
		}
		fieldsMap["code"] = code
	}

	if err := s.roles.Update(ctx, id, fieldsMap); err != nil {
		return nil, service.Unexpected(err)
	}
	if req.PermissionIDs != nil {
		if err := s.assertPermsExist(ctx, req.PermissionIDs); err != nil {
			return nil, err
		}
		if err := s.perms.GrantPermissions(ctx, id, req.PermissionIDs); err != nil {
			return nil, service.Unexpected(err)
		}
	}
	s.cache.InvalidateAll()
	service.AuditLog(ctx, s.audit, operator, service.ActRoleUpdate, "更新角色 "+role.Name+" ("+role.Code+")", "")

	updated, err := s.roles.FindByID(ctx, id)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	count, _ := s.roles.CountUsers(ctx, id)
	return &RoleView{SysRole: *updated, UserCount: count}, nil
}

// Delete 删除角色；内置角色与已被引用的角色禁止删除。
func (s *RoleService) Delete(ctx context.Context, id uint, operator string) error {
	role, err := s.roles.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "角色", id); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	if role.Builtin {
		return errcode.New(errcode.A0422, errcode.WithMsg("内置角色不允许删除"))
	}
	count, err := s.roles.CountUsers(ctx, id)
	if err != nil {
		return service.Unexpected(err)
	}
	if count > 0 {
		return errcode.New(errcode.A0431, errcode.WithMsg("角色已分配给用户，无法删除"))
	}
	if err := s.roles.Delete(ctx, id); err != nil {
		return service.Unexpected(err)
	}
	s.cache.InvalidateAll()
	service.AuditLog(ctx, s.audit, operator, service.ActRoleDelete, "删除角色 "+role.Name+" ("+role.Code+")", "")
	return nil
}

// Permissions 返回指定角色当前已授权的权限节点 ID 列表。
func (s *RoleService) Permissions(ctx context.Context, id uint) ([]uint, error) {
	if _, err := s.roles.FindByID(ctx, id); err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "角色", id); hit {
			return nil, biz
		}
		return nil, service.Unexpected(err)
	}
	ids, err := s.perms.ListPermissionIDsByRoleID(ctx, id)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	if ids == nil {
		ids = []uint{}
	}
	return ids, nil
}

// Grant 全量替换角色的权限集合。
func (s *RoleService) Grant(ctx context.Context, id uint, req *RoleGrantReq, operator string) error {
	if req == nil {
		return service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	role, err := s.roles.FindByID(ctx, id)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "角色", id); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	if err := s.assertPermsExist(ctx, req.PermissionIDs); err != nil {
		return err
	}
	if err := s.perms.GrantPermissions(ctx, id, req.PermissionIDs); err != nil {
		return service.Unexpected(err)
	}
	s.cache.InvalidateAll()
	service.AuditLog(ctx, s.audit, operator, service.ActRoleGrant, "调整角色 "+role.Name+" ("+role.Code+") 的权限", "")
	return nil
}

func (s *RoleService) assertPermsExist(ctx context.Context, permissionIDs []uint) error {
	if len(permissionIDs) == 0 {
		return nil
	}
	count, err := s.perms.CountByIDs(ctx, permissionIDs)
	if err != nil {
		return service.Unexpected(err)
	}
	if int(count) != len(permissionIDs) {
		return service.ParamErr(service.FieldError{Field: "permissionIds", Message: "包含不存在的权限节点"})
	}
	return nil
}

func normalizeRole(req *SaveRoleReq) (*entity.SysRole, []service.FieldError) {
	var errs []service.FieldError
	code := strings.TrimSpace(req.Code)
	if code == "" || len(code) > 64 {
		errs = append(errs, service.FieldError{Field: "code", Message: "角色编码须为 1-64 字符"})
	}
	name := strings.TrimSpace(req.Name)
	if name == "" || len([]rune(name)) > 64 {
		errs = append(errs, service.FieldError{Field: "name", Message: "角色名称须为 1-64 字符"})
	}
	status := entity.StatusEnabled
	if req.Status != nil {
		if *req.Status != entity.StatusDisabled && *req.Status != entity.StatusEnabled {
			errs = append(errs, service.FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
		} else {
			status = *req.Status
		}
	}
	if len(errs) > 0 {
		return nil, errs
	}
	return &entity.SysRole{
		Code:   code,
		Name:   name,
		Remark: strings.TrimSpace(req.Remark),
		Status: status,
		Sort:   req.Sort,
	}, nil
}
