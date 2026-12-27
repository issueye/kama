package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/middleware"
)

func TestHostGuard(t *testing.T) {
	r := gin.New()
	r.Use(middleware.HostGuard([]string{"127.0.0.1", "localhost", "::1"}))
	r.GET("/test", func(c *gin.Context) { c.String(http.StatusOK, "ok") })

	for host, want := range map[string]int{
		"127.0.0.1:7800":  http.StatusOK,
		"localhost:5189":  http.StatusOK,
		"[::1]:7800":      http.StatusOK,
		"evil.example":    http.StatusForbidden,
		"evil.example:80": http.StatusForbidden,
	} {
		w := httptest.NewRecorder()
		req, _ := http.NewRequest(http.MethodGet, "/test", nil)
		req.Host = host
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Errorf("Host %q status = %d, 期望 %d", host, w.Code, want)
		}
	}

	// 空白名单不校验（对外服务默认）。
	r2 := gin.New()
	r2.Use(middleware.HostGuard(nil))
	r2.GET("/test", func(c *gin.Context) { c.String(http.StatusOK, "ok") })
	w := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/test", nil)
	req.Host = "anything.example"
	r2.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Errorf("空白名单应放行, status = %d", w.Code)
	}
}
