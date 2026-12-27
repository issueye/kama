package auth

import (
	"context"
	"errors"
	"strings"
	"time"

	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/hashx"
	"kama/backend/pkg/logx"
	"kama/backend/pkg/tokenx"
)

// Service 负责登录、刷新、登出、个人信息、菜单与自助改密。
type Service struct {
	users    *rbac.UserRepo
	permRepo *rbac.PermissionRepo
	perms    *rbac.PermCache
	audit    service.AuditLogger
	token    *tokenx.Manager[uint]
	features middleware.FeatureChecker
}

func NewService(users *rbac.UserRepo, permRepo *rbac.PermissionRepo, perms *rbac.PermCache, audit service.AuditLogger, token *tokenx.Manager[uint], features middleware.FeatureChecker) *Service {
	return &Service{
		users:    users,
		permRepo: permRepo,
		perms:    perms,
		audit:    audit,
		token:    token,
		features: features,
	}
}

// LoginReq 对应 POST /api/auth/login。
type LoginReq struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// LoginUserInfo 是登录响应里的用户摘要。
type LoginUserInfo struct {
	ID       uint   `json:"id"`
	Username string `json:"username"`
	Nickname string `json:"nickname"`
	Avatar   string `json:"avatar"`
}

// LoginResp 同时用于 refresh；refresh 不回填 User。
type LoginResp struct {
	AccessToken  string         `json:"accessToken"`
	RefreshToken string         `json:"refreshToken"`
	ExpiresIn    int64          `json:"expiresIn"`
	TokenType    string         `json:"tokenType"`
	User         *LoginUserInfo `json:"user,omitempty"`
}

// ProfileResp 对应 GET /api/auth/me。
type ProfileResp struct {
	ID          uint     `json:"id"`
	Username    string   `json:"username"`
	Nickname    string   `json:"nickname"`
	Avatar      string   `json:"avatar"`
	Email       string   `json:"email"`
	Phone       string   `json:"phone"`
	Roles       []string `json:"roles"`
	Permissions []string `json:"permissions"`
}

// ChangePasswordReq 对应 PUT /api/auth/password。
type ChangePasswordReq struct {
	OldPassword string `json:"oldPassword"`
	NewPassword string `json:"newPassword"`
}

// UpdateProfileReq 对应 PUT /api/auth/profile。
type UpdateProfileReq struct {
	Nickname string `json:"nickname"`
	Email    string `json:"email"`
	Phone    string `json:"phone"`
}

// Login 校验口令并签发双令牌。
func (s *Service) Login(ctx context.Context, req *LoginReq, ip string) (*LoginResp, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	username := strings.TrimSpace(req.Username)
	if username == "" || req.Password == "" {
		return nil, service.ParamErr(
			service.FieldError{Field: "username", Message: "用户名不能为空"},
			service.FieldError{Field: "password", Message: "口令不能为空"},
		)
	}

	user, err := s.users.FindByUsername(ctx, username)
	switch {
	case errors.Is(err, repository.ErrNotFound):
		service.AuditLog(ctx, s.audit, username, service.ActLoginFailed, "账号不存在", ip)
		return nil, errcode.New(errcode.A0210)
	case err != nil:
		return nil, service.Unexpected(err)
	}

	if matchErr := hashx.Match(user.Password, req.Password); matchErr != nil {
		if errors.Is(matchErr, hashx.ErrInvalidHash) {
			logx.L().Error("账号口令摘要不可用，需管理员重置", "user_id", user.ID, "error", matchErr)
		}
		service.AuditLog(ctx, s.audit, username, service.ActLoginFailed, "口令不匹配", ip)
		return nil, errcode.New(errcode.A0210)
	}
	if user.Status != entity.StatusEnabled {
		service.AuditLog(ctx, s.audit, username, service.ActLoginFailed, "账号已禁用", ip)
		return nil, errcode.New(errcode.A0213)
	}

	authz, err := s.perms.Authorization(ctx, user.ID)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	access, refresh, expiresIn, err := s.token.SignPair(user.ID, user.Username, authz.RoleCodes())
	if err != nil {
		return nil, service.Unexpected(err)
	}

	if err := s.users.UpdateLastLogin(ctx, user.ID, time.Now().UTC()); err != nil {
		logx.L().Warn("更新最后登录时间失败", "user_id", user.ID, "error", err)
	}
	service.AuditLog(ctx, s.audit, user.Username, service.ActLogin, "登录成功", ip)

	return &LoginResp{
		AccessToken:  access,
		RefreshToken: refresh,
		ExpiresIn:    expiresIn,
		TokenType:    "Bearer",
		User: &LoginUserInfo{
			ID:       user.ID,
			Username: user.Username,
			Nickname: user.Nickname,
			Avatar:   user.Avatar,
		},
	}, nil
}

// Refresh 用 refresh 令牌换新一对令牌。必须且仅接受 token_use == "refresh"。
func (s *Service) Refresh(ctx context.Context, refreshToken string) (*LoginResp, error) {
	claims, err := s.token.ParseUse(refreshToken, tokenx.UseRefresh)
	if err != nil {
		if biz := service.AsBizError(err); biz != nil {
			return nil, biz
		}
		return nil, service.Unexpected(err)
	}

	user, err := s.users.FindByID(ctx, claims.UserID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, errcode.New(errcode.A0200)
	} else if err != nil {
		return nil, service.Unexpected(err)
	}
	if biz := service.UserNotEnabled(user); biz != nil {
		return nil, biz
	}

	authz, err := s.perms.Authorization(ctx, user.ID)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	access, refresh, expiresIn, err := s.token.SignPair(user.ID, user.Username, authz.RoleCodes())
	if err != nil {
		return nil, service.Unexpected(err)
	}
	s.perms.InvalidateUser(user.ID)
	return &LoginResp{
		AccessToken:  access,
		RefreshToken: refresh,
		ExpiresIn:    expiresIn,
		TokenType:    "Bearer",
	}, nil
}

// Logout 退出登录
func (s *Service) Logout(ctx context.Context, uid uint, username, ip string) error {
	service.AuditLog(ctx, s.audit, username, service.ActLogout, "退出登录", ip)
	s.perms.InvalidateUser(uid)
	return nil
}

// Profile 返回当前用户信息与权限编码集合
func (s *Service) Profile(ctx context.Context, uid uint) (*ProfileResp, error) {
	user, err := s.users.FindByID(ctx, uid)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", uid); hit {
			return nil, biz
		}
		return nil, service.Unexpected(err)
	}
	authz, err := s.perms.Authorization(ctx, uid)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	return &ProfileResp{
		ID:          user.ID,
		Username:    user.Username,
		Nickname:    user.Nickname,
		Avatar:      user.Avatar,
		Email:       user.Email,
		Phone:       user.Phone,
		Roles:       authz.RoleCodes(),
		Permissions: authz.Codes(),
	}, nil
}

var menuPermTypes = []string{entity.PermTypeCatalog, entity.PermTypeMenu}

// Menus 返回当前用户可见的菜单树
func (s *Service) Menus(ctx context.Context, uid uint) ([]rbac.PermissionNode, error) {
	authz, err := s.perms.Authorization(ctx, uid)
	if err != nil {
		return nil, service.Unexpected(err)
	}

	var nodes []entity.SysPermission
	if authz.IsSuper() {
		nodes, err = s.permRepo.ListByTypes(ctx, menuPermTypes)
	} else if len(authz.RoleIDs()) > 0 {
		nodes, err = s.permRepo.ListByRoleIDsAndTypes(ctx, authz.RoleIDs(), menuPermTypes)
	}
	if err != nil {
		return nil, service.Unexpected(err)
	}
	nodes, err = s.perms.FilterPermissionsByScope(ctx, nodes)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	return rbac.BuildPermissionNodes(nodes), nil
}

// ChangePassword 自助改密
func (s *Service) ChangePassword(ctx context.Context, uid uint, req *ChangePasswordReq, ip string) error {
	if s.features != nil && !s.features.IsEnabled("allow_self_password") {
		return errcode.New(errcode.A0300, errcode.WithMsg("系统未启用用户自助修改密码功能"))
	}
	if req == nil {
		return service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	if req.OldPassword == "" || req.NewPassword == "" {
		return service.ParamErr(
			service.FieldError{Field: "oldPassword", Message: "原密码不能为空"},
			service.FieldError{Field: "newPassword", Message: "新密码不能为空"},
		)
	}
	strict := s.features != nil && s.features.IsEnabled("strict_password_policy")
	if reason := service.PasswordWeaknessWithPolicy(req.NewPassword, strict); reason != "" {
		return service.ParamErr(service.FieldError{Field: "newPassword", Message: reason})
	}
	if req.NewPassword == req.OldPassword {
		return service.ParamErr(service.FieldError{Field: "newPassword", Message: "新密码不能与原密码相同"})
	}

	user, err := s.users.FindByID(ctx, uid)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", uid); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	if matchErr := hashx.Match(user.Password, req.OldPassword); matchErr != nil {
		if errors.Is(matchErr, hashx.ErrInvalidHash) {
			return service.Unexpected(matchErr)
		}
		return errcode.New(errcode.A0411)
	}

	hash, err := hashx.Hash(req.NewPassword)
	if err != nil {
		return service.Unexpected(err)
	}
	if err := s.users.UpdatePassword(ctx, uid, hash); err != nil {
		return service.Unexpected(err)
	}
	service.AuditLog(ctx, s.audit, user.Username, service.ActPasswordChange, "修改本人口令", ip)
	return nil
}

// UpdateProfile 本人资料自助更新
func (s *Service) UpdateProfile(ctx context.Context, uid uint, req *UpdateProfileReq, ip string) error {
	if req == nil {
		return service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	nickname := strings.TrimSpace(req.Nickname)
	email := strings.TrimSpace(req.Email)
	phone := strings.TrimSpace(req.Phone)

	var fields []service.FieldError
	if len([]rune(nickname)) > 64 {
		fields = append(fields, service.FieldError{Field: "nickname", Message: "昵称长度不能超过 64"})
	}
	if len(email) > 128 {
		fields = append(fields, service.FieldError{Field: "email", Message: "邮箱长度不能超过 128"})
	} else if email != "" && !strings.Contains(email, "@") {
		fields = append(fields, service.FieldError{Field: "email", Message: "邮箱格式不正确"})
	}
	if len(phone) > 32 {
		fields = append(fields, service.FieldError{Field: "phone", Message: "电话长度不能超过 32"})
	}
	if len(fields) > 0 {
		return service.ParamErr(fields...)
	}

	user, err := s.users.FindByID(ctx, uid)
	if err != nil {
		if biz, hit := service.CheckNotFoundErr(err, "账号", uid); hit {
			return biz
		}
		return service.Unexpected(err)
	}
	if err := s.users.Update(ctx, uid, map[string]any{
		"nickname": nickname,
		"email":    email,
		"phone":    phone,
	}); err != nil {
		return service.Unexpected(err)
	}
	service.AuditLog(ctx, s.audit, user.Username, service.ActProfileUpdate, "更新个人资料", ip)
	return nil
}
