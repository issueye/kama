package middleware_test

import (
	"bytes"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/logx"
)

func TestAccessLogRedactsTokenQueryParameters(t *testing.T) {
	gin.SetMode(gin.TestMode)
	oldLogger := logx.L()
	t.Cleanup(func() { logx.SetDefault(oldLogger) })
	var output bytes.Buffer
	logx.SetDefault(slog.New(slog.NewTextHandler(&output, &slog.HandlerOptions{Level: slog.LevelInfo})))

	router := gin.New()
	router.Use(middleware.AccessLog())
	router.GET("/api/stream", func(c *gin.Context) { c.Status(http.StatusNoContent) })
	req := httptest.NewRequest(http.MethodGet, "/api/stream?token=old-secret&access_token=jwt-secret&agent_token=agent-secret&page=2", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	logged := output.String()
	for _, secret := range []string{"old-secret", "jwt-secret", "agent-secret"} {
		if strings.Contains(logged, secret) {
			t.Fatalf("访问日志泄露 %q: %s", secret, logged)
		}
	}
	if strings.Count(logged, "REDACTED") != 3 {
		t.Fatalf("访问日志未完整脱敏: %s", logged)
	}
	if !strings.Contains(logged, "page=2") {
		t.Fatalf("非敏感参数不应被删除: %s", logged)
	}
}

func TestAccessLogRedactsMalformedSensitiveQuery(t *testing.T) {
	gin.SetMode(gin.TestMode)
	oldLogger := logx.L()
	t.Cleanup(func() { logx.SetDefault(oldLogger) })
	var output bytes.Buffer
	logx.SetDefault(slog.New(slog.NewTextHandler(&output, &slog.HandlerOptions{Level: slog.LevelInfo})))

	router := gin.New()
	router.Use(middleware.AccessLog())
	router.GET("/api/stream", func(c *gin.Context) { c.Status(http.StatusNoContent) })
	req := httptest.NewRequest(http.MethodGet, "/api/stream?access_token=secret%zz&agent_token=agent-secret-malformed", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	logged := output.String()
	if strings.Contains(logged, "secret%zz") || strings.Contains(logged, "agent-secret-malformed") {
		t.Fatalf("非法 query 绕过脱敏: %s", logged)
	}
}
