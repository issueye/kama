package middleware_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/config"
	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/tokenx"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func TestRecoveryMiddleware(t *testing.T) {
	r := gin.New()
	r.Use(middleware.RequestID())
	r.Use(middleware.Recover())
	r.GET("/panic", func(c *gin.Context) {
		panic("something went terribly wrong")
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/panic", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d", w.Code)
	}
	if w.Header().Get("X-Request-Id") == "" {
		t.Fatalf("expected X-Request-Id header")
	}
}

func TestCORSMiddleware(t *testing.T) {
	r := gin.New()
	r.Use(middleware.CORS(config.Cors{
		AllowAll: true,
	}))
	r.GET("/test", func(c *gin.Context) {
		c.String(http.StatusOK, "ok")
	})

	// Preflight OPTIONS
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodOptions, "/test", nil)
	req.Header.Set("Origin", "http://localhost:3000")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204 for options, got %d", w.Code)
	}
	if w.Header().Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("unexpected allow origin: %s", w.Header().Get("Access-Control-Allow-Origin"))
	}
	if w.Header().Get("Access-Control-Allow-Credentials") != "" {
		t.Fatal("allowAll CORS must not enable credentials")
	}
}

func TestCORSMiddlewareAllowsCredentialsOnlyForExactOrigin(t *testing.T) {
	r := gin.New()
	r.Use(middleware.CORS(config.Cors{Origins: []string{"http://localhost:5174"}}))
	r.GET("/test", func(c *gin.Context) { c.String(http.StatusOK, "ok") })

	allowed := httptest.NewRecorder()
	allowedReq, _ := http.NewRequest(http.MethodOptions, "/test", nil)
	allowedReq.Header.Set("Origin", "http://localhost:5174")
	r.ServeHTTP(allowed, allowedReq)
	if allowed.Header().Get("Access-Control-Allow-Origin") != "http://localhost:5174" || allowed.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Fatalf("expected credentialed exact origin, headers=%v", allowed.Header())
	}

	denied := httptest.NewRecorder()
	deniedReq, _ := http.NewRequest(http.MethodOptions, "/test", nil)
	deniedReq.Header.Set("Origin", "http://evil.example")
	r.ServeHTTP(denied, deniedReq)
	if denied.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unlisted origin, got %d", denied.Code)
	}
}

type mockAuthLoader struct {
	authz *middleware.UserAuthContext
	err   error
}

func (m *mockAuthLoader) LoadAuthContext(ctx context.Context, userID uint) (*middleware.UserAuthContext, error) {
	return m.authz, m.err
}

type mockAccessTokenVerifier struct {
	identity *middleware.VerifiedIdentity
	err      error
}

func (m mockAccessTokenVerifier) Verify(context.Context, string) (*middleware.VerifiedIdentity, error) {
	return m.identity, m.err
}

func TestAuthAndPermMiddleware(t *testing.T) {
	tm := tokenx.NewManager[uint]("jwt-secret-key-at-least-32-chars-long", "testissuer", 1*time.Hour, 24*time.Hour)
	loader := &mockAuthLoader{
		authz: &middleware.UserAuthContext{
			UID:         100,
			Username:    "alice",
			Roles:       []string{"operator"},
			Permissions: []string{"user:list", "user:create"},
		},
	}

	r := gin.New()
	authMiddleware := middleware.Auth(tm, loader)

	protected := r.Group("/api", authMiddleware)
	protected.GET("/users", middleware.Perm("user:list"), func(c *gin.Context) {
		uid, _ := c.Get(middleware.CtxUID)
		c.JSON(http.StatusOK, gin.H{"uid": uid})
	})
	protected.DELETE("/users/:id", middleware.Perm("user:delete"), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"deleted": true})
	})

	// Case 1: Missing Token -> 401
	w1 := httptest.NewRecorder()
	req1, _ := http.NewRequest(http.MethodGet, "/api/users", nil)
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on missing token, got %d", w1.Code)
	}

	// Case 2: Using Refresh Token on Access Route -> 400 A0211
	_, refreshToken, _, err := tm.SignPair(100, "alice", []string{"operator"})
	if err != nil {
		t.Fatalf("SignPair failed: %v", err)
	}
	w2 := httptest.NewRecorder()
	req2, _ := http.NewRequest(http.MethodGet, "/api/users", nil)
	req2.Header.Set("Authorization", "Bearer "+refreshToken)
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on refresh token used for access, got %d", w2.Code)
	}

	// Case 3: Valid Access Token and Permitted Action
	accessToken, _, _, err := tm.SignPair(100, "alice", []string{"operator"})
	if err != nil {
		t.Fatalf("SignPair failed: %v", err)
	}
	w3 := httptest.NewRecorder()
	req3, _ := http.NewRequest(http.MethodGet, "/api/users", nil)
	req3.Header.Set("Authorization", "Bearer "+accessToken)
	r.ServeHTTP(w3, req3)
	if w3.Code != http.StatusOK {
		t.Fatalf("expected 200 on permitted action, got %d", w3.Code)
	}

	// Case 4: Valid Access Token but Action NOT Permitted -> 403 A0301
	w4 := httptest.NewRecorder()
	req4, _ := http.NewRequest(http.MethodDelete, "/api/users/1", nil)
	req4.Header.Set("Authorization", "Bearer "+accessToken)
	r.ServeHTTP(w4, req4)
	if w4.Code != http.StatusForbidden {
		t.Fatalf("expected 403 on denied permission, got %d", w4.Code)
	}
}

func TestMachineAuthAllowsAgentProxyRequests(t *testing.T) {
	tm := tokenx.NewManager[uint]("jwt-secret-key-at-least-32-chars-long", "testissuer", 1*time.Hour, 24*time.Hour)
	loader := &mockAuthLoader{
		authz: &middleware.UserAuthContext{
			UID:         100,
			Username:    "alice",
			Roles:       []string{"operator"},
			Permissions: []string{}, // 没有任何权限；机器身份应直接通过
		},
	}
	r := gin.New()
	authMiddleware := middleware.MachineAuth("agent-shared-secret", middleware.Auth(tm, loader))
	protected := r.Group("/api", authMiddleware)
	protected.GET("/services", middleware.Perm("ops:service:list"), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"machine":  c.GetBool(middleware.CtxMachine),
			"username": c.GetString(middleware.CtxUsername),
		})
	})

	// 正确机器密钥：无用户 JWT 也应放行，并绕过 RBAC。
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/api/services", nil)
	req.Header.Set("X-Agent-Token", "agent-shared-secret")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("机器密钥应放行, got %d body=%s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), `"machine":true`) || !strings.Contains(w.Body.String(), `"username":"agent"`) {
		t.Fatalf("机器身份上下文不符: %s", w.Body.String())
	}

	// 错误机器密钥且无 JWT：仍然 401 A0200，不能降级为匿名。
	w2 := httptest.NewRecorder()
	req2, _ := http.NewRequest(http.MethodGet, "/api/services", nil)
	req2.Header.Set("X-Agent-Token", "wrong")
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusUnauthorized {
		t.Fatalf("错误机器密钥应 401, got %d", w2.Code)
	}
}

func TestMachineAuthFuncSwitchesWithRuntimeMode(t *testing.T) {
	tm := tokenx.NewManager[uint]("jwt-secret-key-at-least-32-chars-long", "testissuer", 1*time.Hour, 24*time.Hour)
	loader := &mockAuthLoader{authz: &middleware.UserAuthContext{UID: 1, Username: "alice"}}
	mode := "standalone"
	provider := func() string {
		if mode == "agent" {
			return "agent-shared-secret"
		}
		return ""
	}
	r := gin.New()
	protected := r.Group("/api", middleware.MachineAuthFunc(provider, middleware.Auth(tm, loader)))
	protected.GET("/services", middleware.Perm("ops:service:list"), func(c *gin.Context) { c.Status(http.StatusOK) })

	do := func() int {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/api/services", nil)
		req.Header.Set("X-Agent-Token", "agent-shared-secret")
		r.ServeHTTP(w, req)
		return w.Code
	}

	if got := do(); got != http.StatusUnauthorized {
		t.Fatalf("standalone 不应接受机器 token, got %d", got)
	}
	mode = "agent"
	if got := do(); got != http.StatusOK {
		t.Fatalf("热切换为 agent 后应接受机器 token, got %d", got)
	}
	mode = "controller"
	if got := do(); got != http.StatusUnauthorized {
		t.Fatalf("切回 controller 后应重新拒绝, got %d", got)
	}
}

func TestSuperAdminBypassPerm(t *testing.T) {
	tm := tokenx.NewManager[uint]("jwt-secret-key-at-least-32-chars-long", "testissuer", 1*time.Hour, 24*time.Hour)
	loader := &mockAuthLoader{
		authz: &middleware.UserAuthContext{
			UID:         1,
			Username:    "admin",
			Roles:       []string{"admin"},
			Permissions: []string{"*"},
		},
	}

	r := gin.New()
	authMiddleware := middleware.Auth(tm, loader)
	protected := r.Group("/api", authMiddleware)
	protected.DELETE("/users/:id", middleware.Perm("user:delete"), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"deleted": true})
	})

	token, _, _, _ := tm.SignPair(1, "admin", []string{"admin"})
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodDelete, "/api/users/99", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("admin with * permission must bypass permission check, got %d", w.Code)
	}
}

func TestAuthLoaderError(t *testing.T) {
	tm := tokenx.NewManager[uint]("jwt-secret-key-at-least-32-chars-long", "testissuer", 1*time.Hour, 24*time.Hour)
	loader := &mockAuthLoader{
		err: errcode.New(errcode.A0213), // Disabled
	}

	r := gin.New()
	r.GET("/api/test", middleware.Auth(tm, loader), func(c *gin.Context) {
		c.String(http.StatusOK, "ok")
	})

	token, _, _, _ := tm.SignPair(1, "user", []string{})
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/api/test", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when account is disabled/unauthenticated, got %d", w.Code)
	}
}

func TestAuthWithExternalVerifierLoadsLocalRBAC(t *testing.T) {
	loader := &mockAuthLoader{authz: &middleware.UserAuthContext{
		UID: 42, Username: "alice", Roles: []string{"viewer"}, Permissions: []string{"dashboard"},
	}}
	verifier := mockAccessTokenVerifier{identity: &middleware.VerifiedIdentity{
		UserID: 42, Provider: "base", SessionID: "sid-1", TokenID: "jti-1",
	}}

	r := gin.New()
	r.GET("/api/test", middleware.AuthWithVerifier(verifier, loader), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"provider": c.GetString(middleware.CtxProvider),
			"sid":      c.GetString(middleware.CtxSessionID),
			"jti":      c.GetString(middleware.CtxTokenID),
		})
	})

	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/api/test", nil)
	req.Header.Set("Authorization", "Bearer external-token")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	if w.Body.String() != `{"jti":"jti-1","provider":"base","sid":"sid-1"}` {
		t.Fatalf("unexpected identity context: %s", w.Body.String())
	}
}
