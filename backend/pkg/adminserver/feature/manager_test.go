package feature_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/database"
	"kama/backend/pkg/adminserver/feature"
	"kama/backend/pkg/adminserver/middleware"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/response"
	"gorm.io/gorm"
)

func init() {
	gin.SetMode(gin.TestMode)
}

func setupTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := database.OpenMemorySQLite()
	if err != nil {
		t.Fatalf("open sqlite failed: %v", err)
	}
	if err := db.AutoMigrate(&entity.SysSetting{}); err != nil {
		t.Fatalf("auto migrate failed: %v", err)
	}
	return db
}

// 1. 测试种子初始化与默认值读取
func TestFeatureManager_SeedsAndDefaults(t *testing.T) {
	db := setupTestDB(t)
	mgr := feature.NewManager(db)

	if err := mgr.Seeds(db); err != nil {
		t.Fatalf("Seeds failed: %v", err)
	}

	// 测试默认开关
	if !mgr.IsEnabled("feature.audit_enabled") {
		t.Fatalf("expected audit_enabled true by default")
	}
	// 测试短名称解析
	if !mgr.IsEnabled("audit_enabled") {
		t.Fatalf("expected audit_enabled (short name) true by default")
	}
	if !mgr.IsEnabled("allow_self_password") {
		t.Fatalf("expected allow_self_password true by default")
	}
	if mgr.IsEnabled("strict_password_policy") {
		t.Fatalf("expected strict_password_policy false by default")
	}
	if !mgr.IsEnabled("enable_tabs") {
		t.Fatalf("expected enable_tabs true by default")
	}

	// 测试默认字符串读取
	siteName := mgr.GetString("site.name", "default")
	if siteName != "AdminServer" {
		t.Fatalf("expected site.name 'AdminServer', got '%s'", siteName)
	}

	// 测试 Features 字典
	features := mgr.Features()
	if !features["audit_enabled"] || !features["feature.audit_enabled"] {
		t.Fatalf("expected features dictionary to contain both aliases for audit_enabled")
	}
	if features["strict_password_policy"] {
		t.Fatalf("expected strict_password_policy false in features dictionary")
	}
}

// 2. 测试动态更新即刻生效（零重启）
func TestFeatureManager_LiveUpdate(t *testing.T) {
	db := setupTestDB(t)
	mgr := feature.NewManager(db)
	ctx := context.Background()
	_ = mgr.Seeds(db)

	if !mgr.IsEnabled("audit_enabled") {
		t.Fatalf("initial audit_enabled should be true")
	}

	// 动态更新为 false
	if err := mgr.Set(ctx, "feature.audit_enabled", "false"); err != nil {
		t.Fatalf("Set failed: %v", err)
	}

	// 即时生效判断
	if mgr.IsEnabled("audit_enabled") {
		t.Fatalf("audit_enabled should be false immediately after update")
	}

	// 再次批量更新
	err := mgr.BatchSet(ctx, map[string]string{
		"feature.audit_enabled":          "true",
		"feature.strict_password_policy": "true",
		"feature.enable_tabs":            "false",
	})
	if err != nil {
		t.Fatalf("BatchSet failed: %v", err)
	}

	if !mgr.IsEnabled("audit_enabled") {
		t.Fatalf("audit_enabled should be true")
	}
	if !mgr.IsEnabled("strict_password_policy") {
		t.Fatalf("strict_password_policy should be true")
	}
	if mgr.IsEnabled("enable_tabs") {
		t.Fatalf("enable_tabs should be false")
	}
}

// 3. 测试纳秒级内存缓存命中
func BenchmarkFeatureManager_IsEnabled(b *testing.B) {
	db, _ := database.OpenMemorySQLite()
	_ = db.AutoMigrate(&entity.SysSetting{})
	mgr := feature.NewManager(db)
	_ = mgr.Seeds(db)

	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = mgr.IsEnabled("audit_enabled")
	}
}

// 4. 测试 RequireFeature 路由级中间件
func TestMiddleware_RequireFeature(t *testing.T) {
	db := setupTestDB(t)
	mgr := feature.NewManager(db)
	_ = mgr.Seeds(db)

	r := gin.New()
	r.GET("/protected-feature", middleware.RequireFeature(mgr, "test_feature"), func(c *gin.Context) {
		response.OK(c, "success")
	})

	// 1) 未开启时拦截
	w1 := httptest.NewRecorder()
	req1, _ := http.NewRequest(http.MethodGet, "/protected-feature", nil)
	r.ServeHTTP(w1, req1)

	if w1.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden when feature disabled, got %d", w1.Code)
	}

	// 2) 开启后放行
	_ = mgr.Set(context.Background(), "feature.test_feature", "true")
	w2 := httptest.NewRecorder()
	req2, _ := http.NewRequest(http.MethodGet, "/protected-feature", nil)
	r.ServeHTTP(w2, req2)

	if w2.Code != http.StatusOK {
		t.Fatalf("expected 200 OK after feature enabled, got %d", w2.Code)
	}
}
