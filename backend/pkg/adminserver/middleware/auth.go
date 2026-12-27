package middleware

import (
	"context"
	"crypto/subtle"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/response"
	"kama/backend/pkg/tokenx"
)

const (
	CtxUID       = "uid"
	CtxUsername  = "username"
	CtxRoles     = "roles"
	CtxPerms     = "perms"
	CtxProvider  = "auth_provider"
	CtxSessionID = "auth_session_id"
	CtxTokenID   = "auth_token_id"
	// CtxMachine 标记本次请求已通过 X-Agent-Token 机器身份认证。
	CtxMachine = "auth_machine"
)

// UserAuthContext 承载登录会话中的用户信息与权限集合
type UserAuthContext struct {
	UID         uint
	Username    string
	Roles       []string
	Permissions []string
}

// UserAuthLoader 接口供鉴权中间件加载用户实时状态与权限树（解耦具体 Repository/Service）
type UserAuthLoader interface {
	LoadAuthContext(ctx context.Context, userID uint) (*UserAuthContext, error)
}

// VerifiedIdentity 是访问令牌验证器返回的最小身份声明。
// 权限仍由 UserAuthLoader 从本地 RBAC 实时装载，外部 claims 不直接放行。
type VerifiedIdentity struct {
	UserID    uint
	Provider  string
	SessionID string
	TokenID   string
}

// AccessTokenVerifier 抽象本地 JWT 与 OIDC access token 的共同验证入口。
type AccessTokenVerifier interface {
	Verify(ctx context.Context, rawToken string) (*VerifiedIdentity, error)
}

type legacyTokenVerifier struct{ manager *tokenx.Manager[uint] }

func (v legacyTokenVerifier) Verify(_ context.Context, rawToken string) (*VerifiedIdentity, error) {
	claims, err := v.manager.Parse(rawToken)
	if err != nil {
		return nil, err
	}
	return &VerifiedIdentity{UserID: claims.UserID, Provider: "local"}, nil
}

// Auth 创建 legacy 本地 JWT 鉴权中间件，保留现有调用方兼容。
func Auth(tm *tokenx.Manager[uint], loader UserAuthLoader) gin.HandlerFunc {
	return AuthWithVerifier(legacyTokenVerifier{manager: tm}, loader)
}

// AuthWithVerifier 使用可插拔访问令牌验证器，并在验证后加载本地用户与 RBAC。
func AuthWithVerifier(verifier AccessTokenVerifier, loader UserAuthLoader) gin.HandlerFunc {
	return func(c *gin.Context) {
		token, ok := AccessToken(c)
		if !ok {
			response.Fail(c, errcode.A0200)
			c.Abort()
			return
		}

		identity, err := verifier.Verify(c.Request.Context(), token)
		if err != nil {
			response.FailErr(c, err)
			c.Abort()
			return
		}
		if identity == nil || identity.UserID == 0 {
			response.Fail(c, errcode.A0211)
			c.Abort()
			return
		}

		authz, err := loader.LoadAuthContext(c.Request.Context(), identity.UserID)
		if err != nil {
			response.FailErr(c, err)
			c.Abort()
			return
		}

		c.Set(CtxUID, authz.UID)
		c.Set(CtxUsername, authz.Username)
		c.Set(CtxRoles, authz.Roles)
		c.Set(CtxPerms, authz.Permissions)
		c.Set(CtxProvider, identity.Provider)
		c.Set(CtxSessionID, identity.SessionID)
		c.Set(CtxTokenID, identity.TokenID)
		c.Next()
	}
}

// MachineAuth 在常规用户鉴权之前识别 X-Agent-Token。
//
// 仅由 Agent 模式宿主启用（Options.MachineToken）：中心 Controller 代理用户请求到
// Agent 的业务 API 时携带共享密钥，Agent 无法验证中心签发的用户 JWT，因此以机器身份
// 放行；权限检查由 HasAnyPermission 对 CtxMachine 直接通过。密钥为空或请求头缺失/错误时
// 原样交给 next（常规 JWT 鉴权），仍然返回 A0200，不会降级为匿名。
func MachineAuth(expected string, next gin.HandlerFunc) gin.HandlerFunc {
	return MachineAuthFunc(func() string { return expected }, next)
}

// MachineAuthFunc 是 MachineAuth 的动态版本：每个请求读取当前生效的机器密钥。
// 用于运行期切换 Agent 模式的宿主；返回空串表示当前不启用机器通道。
func MachineAuthFunc(token func() string, next gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		expected := ""
		if token != nil {
			expected = strings.TrimSpace(token())
		}
		got := strings.TrimSpace(c.GetHeader("X-Agent-Token"))
		if expected != "" && got != "" &&
			subtle.ConstantTimeCompare([]byte(got), []byte(expected)) == 1 {
			c.Set(CtxMachine, true)
			c.Set(CtxUsername, "agent")
			c.Set(CtxProvider, "agent")
			c.Next()
			return
		}
		next(c)
	}
}

// Perm 命中任一权限编码即放行；超管通配符或 admin 角色短路放行；否则 403 / A0301。
func Perm(codes ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if len(codes) == 0 || HasAnyPermission(c, codes) {
			c.Next()
			return
		}
		response.Fail(c, errcode.A0301)
		c.Abort()
	}
}

// BearerToken 从 Authorization 请求头中解析 Bearer 令牌
func BearerToken(c *gin.Context) (string, bool) {
	scheme, credential, found := strings.Cut(strings.TrimSpace(c.GetHeader("Authorization")), " ")
	if !found || !strings.EqualFold(scheme, "Bearer") {
		return "", false
	}
	credential = strings.TrimSpace(credential)
	return credential, credential != ""
}

// AccessToken 优先读取 Authorization: Bearer；仅 WebSocket upgrade 或 SSE
// 请求允许使用 ?access_token=，避免令牌出现在普通 HTTP URL/访问日志中。
func AccessToken(c *gin.Context) (string, bool) {
	if token, ok := BearerToken(c); ok {
		return token, true
	}
	if !AllowsQueryAccessToken(c.Request) {
		return "", false
	}
	token := strings.TrimSpace(c.Query("access_token"))
	return token, token != ""
}

// AllowsQueryAccessToken 报告请求是否属于浏览器无法自定义 Authorization 的
// 流式协议。普通 GET/POST 即使携带 access_token 也必须返回未登录。
func AllowsQueryAccessToken(r *http.Request) bool {
	if r == nil {
		return false
	}
	if strings.Contains(strings.ToLower(r.Header.Get("Accept")), "text/event-stream") {
		return true
	}
	connectionHasUpgrade := headerHasToken(r.Header.Get("Connection"), "upgrade")
	upgradeIsWebSocket := strings.EqualFold(strings.TrimSpace(r.Header.Get("Upgrade")), "websocket")
	return connectionHasUpgrade && upgradeIsWebSocket
}

func headerHasToken(value, want string) bool {
	for _, item := range strings.Split(value, ",") {
		if strings.EqualFold(strings.TrimSpace(item), want) {
			return true
		}
	}
	return false
}

// HasAnyPermission 校验上下文权限是否命中
func HasAnyPermission(c *gin.Context, want []string) bool {
	// 机器身份（中心代理到 Agent 的业务请求）没有用户身份，授权由共享密钥隐含。
	if machine, ok := c.Get(CtxMachine); ok {
		if allowed, _ := machine.(bool); allowed {
			return true
		}
	}

	rawPerms, _ := c.Get(CtxPerms)
	granted, _ := rawPerms.([]string)

	for _, code := range granted {
		if code == "*" {
			return true
		}
	}
	if HasAdminRole(c) {
		return true
	}

	for _, code := range granted {
		for _, need := range want {
			if code == need {
				return true
			}
		}
	}
	return false
}

// HasAdminRole 判断请求是否持有 admin 角色
func HasAdminRole(c *gin.Context) bool {
	rawRoles, _ := c.Get(CtxRoles)
	roles, _ := rawRoles.([]string)
	for _, role := range roles {
		if role == entity.RoleAdmin {
			return true
		}
	}
	return false
}
