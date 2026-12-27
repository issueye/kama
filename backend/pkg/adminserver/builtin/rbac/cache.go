package rbac

import (
	"context"
	"errors"
	"sort"
	"sync"
	"time"

	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
)

// DefaultPermCacheTTL 是进程内权限缓存的默认有效期（60s，key=uid）。
const DefaultPermCacheTTL = 60 * time.Second

type Authorization struct {
	roleIDs   []uint
	roles     []string
	codes     []string
	super     bool
	expiresAt time.Time
}

func (a *Authorization) RoleIDs() []uint     { return a.roleIDs }
func (a *Authorization) RoleCodes() []string { return a.roles }
func (a *Authorization) Codes() []string     { return a.codes }
func (a *Authorization) IsSuper() bool       { return a.super }

// PermCache 把 uid → (角色, 权限编码) 的解析结果缓存在进程内 60s。
type PermCache struct {
	ttl   time.Duration
	users *UserRepo
	perms *PermissionRepo
	scope PermissionScope

	mu      sync.RWMutex
	entries map[uint]*Authorization
}

func NewPermCache(users *UserRepo, perms *PermissionRepo, scopes ...PermissionScope) *PermCache {
	return NewPermCacheTTL(users, perms, DefaultPermCacheTTL, scopes...)
}

func NewPermCacheTTL(users *UserRepo, perms *PermissionRepo, ttl time.Duration, scopes ...PermissionScope) *PermCache {
	if ttl <= 0 {
		ttl = DefaultPermCacheTTL
	}
	var scope PermissionScope
	if len(scopes) > 0 {
		scope = scopes[0]
	}
	return &PermCache{
		ttl:     ttl,
		users:   users,
		perms:   perms,
		scope:   scope,
		entries: make(map[uint]*Authorization),
	}
}

// Authorization 解析并缓存某用户当前的角色与权限编码。
func (c *PermCache) Authorization(ctx context.Context, uid uint) (*Authorization, error) {
	if uid == 0 {
		return nil, errors.New("rbac: 解析授权需要非零用户 ID")
	}

	c.mu.RLock()
	cached, hit := c.entries[uid]
	c.mu.RUnlock()
	if hit && time.Now().Before(cached.expiresAt) {
		return cached, nil
	}

	roles, err := c.users.ListRolesByUserID(ctx, uid)
	if err != nil {
		return nil, err
	}

	authz := &Authorization{
		roles:     []string{},
		codes:     []string{},
		expiresAt: time.Now().Add(c.ttl),
	}
	for _, role := range roles {
		if role.Status != entity.StatusEnabled {
			continue
		}
		authz.roleIDs = append(authz.roleIDs, role.ID)
		authz.roles = append(authz.roles, role.Code)
		if role.Code == entity.RoleAdmin {
			authz.super = true
		}
	}

	switch {
	case authz.super:
		authz.codes = []string{service.PermWildcard}
	case len(authz.roleIDs) > 0:
		permissions, listErr := c.perms.ListByRoleIDs(ctx, authz.roleIDs)
		if listErr != nil {
			return nil, listErr
		}
		permissions, listErr = filterPermissionsByScope(ctx, c.scope, permissions)
		if listErr != nil {
			return nil, listErr
		}
		authz.codes = make([]string, 0, len(permissions))
		for _, permission := range permissions {
			authz.codes = append(authz.codes, permission.Code)
		}
		sort.Strings(authz.codes)
	}

	c.mu.Lock()
	c.entries[uid] = authz
	c.mu.Unlock()
	return authz, nil
}

// FilterPermissionsByScope 过滤当前归属服务状态不可用的菜单/权限节点。
func (c *PermCache) FilterPermissionsByScope(ctx context.Context, permissions []entity.SysPermission) ([]entity.SysPermission, error) {
	return filterPermissionsByScope(ctx, c.scope, permissions)
}

// Codes 返回权限编码集合；超管为 ["*"]，无权限为 []。
func (c *PermCache) Codes(ctx context.Context, uid uint) ([]string, error) {
	authz, err := c.Authorization(ctx, uid)
	if err != nil {
		return nil, err
	}
	return authz.codes, nil
}

// RoleCodes 返回启用中的角色编码。
func (c *PermCache) RoleCodes(ctx context.Context, uid uint) ([]string, error) {
	authz, err := c.Authorization(ctx, uid)
	if err != nil {
		return nil, err
	}
	return authz.roles, nil
}

// InvalidateUser 作废单个用户的权限缓存。
func (c *PermCache) InvalidateUser(uid uint) {
	c.mu.Lock()
	delete(c.entries, uid)
	c.mu.Unlock()
}

// InvalidateAll 清空整表权限缓存。
func (c *PermCache) InvalidateAll() {
	c.mu.Lock()
	clear(c.entries)
	c.mu.Unlock()
}

// LoadAuthContext 实现 middleware.UserAuthLoader 接口，供鉴权中间件解析与校验用户。
func (c *PermCache) LoadAuthContext(ctx context.Context, userID uint) (*middleware.UserAuthContext, error) {
	user, err := c.users.FindByID(ctx, userID)
	if err != nil {
		return nil, errcode.New(errcode.A0200)
	}
	if user.Status != entity.StatusEnabled {
		return nil, errcode.New(errcode.A0213)
	}

	authz, err := c.Authorization(ctx, userID)
	if err != nil {
		return nil, service.Unexpected(err)
	}

	return &middleware.UserAuthContext{
		UID:         user.ID,
		Username:    user.Username,
		Roles:       authz.roles,
		Permissions: authz.codes,
	}, nil
}
