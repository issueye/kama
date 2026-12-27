package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/tokenx"
)

func TestQueryAccessTokenIsStreamingOnly(t *testing.T) {
	gin.SetMode(gin.TestMode)
	manager := tokenx.NewManager[uint]("streaming-query-secret-at-least-32-chars", "ops", time.Hour, 24*time.Hour)
	access, _, _, err := manager.SignPair(7, "stream-user", []string{"viewer"})
	if err != nil {
		t.Fatal(err)
	}
	loader := &mockAuthLoader{authz: &middleware.UserAuthContext{
		UID: 7, Username: "stream-user", Roles: []string{"viewer"}, Permissions: []string{"dashboard"},
	}}
	router := gin.New()
	router.GET("/api/stream", middleware.Auth(manager, loader), func(c *gin.Context) {
		c.Status(http.StatusNoContent)
	})

	for _, tc := range []struct {
		name       string
		headers    map[string]string
		wantStatus int
	}{
		{name: "ordinary http", wantStatus: http.StatusUnauthorized},
		{name: "websocket", headers: map[string]string{"Connection": "keep-alive, Upgrade", "Upgrade": "websocket"}, wantStatus: http.StatusNoContent},
		{name: "sse", headers: map[string]string{"Accept": "text/event-stream, application/json"}, wantStatus: http.StatusNoContent},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/stream?access_token="+access, nil)
			for key, value := range tc.headers {
				req.Header.Set(key, value)
			}
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status=%d want=%d body=%s", rec.Code, tc.wantStatus, rec.Body.String())
			}
		})
	}
}

func TestAccessTokenPrefersAuthorizationHeader(t *testing.T) {
	gin.SetMode(gin.TestMode)
	manager := tokenx.NewManager[uint]("header-precedence-secret-at-least-32-chars", "ops", time.Hour, 24*time.Hour)
	access, _, _, err := manager.SignPair(8, "header-user", nil)
	if err != nil {
		t.Fatal(err)
	}
	loader := &mockAuthLoader{authz: &middleware.UserAuthContext{UID: 8, Username: "header-user"}}
	router := gin.New()
	router.GET("/api/stream", middleware.Auth(manager, loader), func(c *gin.Context) {
		c.Status(http.StatusNoContent)
	})
	req := httptest.NewRequest(http.MethodGet, "/api/stream?access_token=wrong", nil)
	req.Header.Set("Authorization", "Bearer "+access)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("header token should win, status=%d body=%s", rec.Code, rec.Body.String())
	}
}
