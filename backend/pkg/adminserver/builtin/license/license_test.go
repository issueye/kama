package license

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/samber/do"
	adminserver "kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/feature"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	core "kama/backend/pkg/license"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
)

var (
	_ adminserver.Module   = (*Module)(nil)
	_ adminserver.APIGuard = (*Module)(nil)
)

const testRegistry = `{
  "system":"base",
  "systemName":"Base Admin",
  "version":"1.0",
  "editions":{
    "free":{"name":"免费版","quotas":{"screen":1},"features":[]},
    "professional":{"name":"专业版","quotas":{"screen":2},"features":["screen_export"]}
  },
  "quotaDefs":{"screen":{"label":"屏幕","unit":"个"}},
  "featureDefs":{"screen_export":{"label":"导出"}},
  "quotaResources":[
    {"quotaKey":"screen","pathPattern":"^POST /api/screens$"},
    {"quotaKey":"screen","pathPattern":"^POST /api/screens/import$"},
    {"quotaKey":"screen","pathPattern":"^POST /api/screens/[^/]+/copy$"},
    {"quotaKey":"screen","pathPattern":"^POST /api/screens/[^/]+/derive$"}
  ]
}`

type memorySettingStore struct {
	mu     sync.Mutex
	values map[string]string
}

func newMemoryStore() *memorySettingStore {
	return &memorySettingStore{values: make(map[string]string)}
}

func (m *memorySettingStore) GetByKey(_ context.Context, key string) (*entity.SysSetting, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	value, ok := m.values[key]
	if !ok {
		return nil, repository.ErrNotFound
	}
	return &entity.SysSetting{Key: key, Value: value}, nil
}

func (m *memorySettingStore) SaveMap(_ context.Context, values map[string]string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	for key, value := range values {
		m.values[key] = value
	}
	return nil
}

func (m *memorySettingStore) set(key, value string) {
	m.mu.Lock()
	m.values[key] = value
	m.mu.Unlock()
}

type fixture struct {
	now     time.Time
	public  ed25519.PublicKey
	private ed25519.PrivateKey
	store   *memorySettingStore
	service *LicenseService
}

func newFixture(t *testing.T, mutate ...func(*Config)) fixture {
	t.Helper()
	public, private, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 9, 24, 12, 0, 0, 0, time.UTC)
	store := newMemoryStore()
	config := Config{
		Enabled:      true,
		SystemCode:   "base",
		RegistryJSON: testRegistry,
		PublicKey:    base64.StdEncoding.EncodeToString(public),
		CacheTTL:     time.Minute,
		Now:          func() time.Time { return now },
	}
	for _, fn := range mutate {
		fn(&config)
	}
	service, err := NewService(config, store)
	if err != nil {
		t.Fatal(err)
	}
	return fixture{now: now, public: public, private: private, store: store, service: service}
}

func (f fixture) payload(mutate ...func(*core.Payload)) *core.Payload {
	payload := &core.Payload{
		V:         core.FormatVersion,
		System:    "base",
		LicenseID: "BASE-TEST-001",
		Edition:   core.EditionProfessional,
		Licensee:  "Test Customer",
		Quotas:    map[string]int{"screen": 2},
		Features:  []string{"screen_export"},
		IssuedAt:  f.now.Add(-time.Hour),
	}
	for _, fn := range mutate {
		fn(payload)
	}
	return payload
}

func (f fixture) sign(t *testing.T, payload *core.Payload, private ...ed25519.PrivateKey) string {
	t.Helper()
	key := f.private
	if len(private) > 0 {
		key = private[0]
	}
	token, _, err := core.Sign(key, payload)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func TestServiceImportAndStatusUsePublicKeyOnly(t *testing.T) {
	f := newFixture(t)
	token := f.sign(t, f.payload())
	status, err := f.service.Import(context.Background(), token)
	if err != nil {
		t.Fatalf("public-key-only import failed: %v", err)
	}
	if !status.Valid || status.LicenseID != "BASE-TEST-001" || status.Quotas["screen"] != 2 {
		t.Fatalf("unexpected status: %+v", status)
	}
	if !status.PublicKeyConfigured || status.KeyFingerprint == "" {
		t.Fatal("configured public key should be reported by fingerprint only")
	}
}

func TestServiceRejectsForgedExpiredAndSystemMismatch(t *testing.T) {
	f := newFixture(t)
	_, forgedPrivate, _ := ed25519.GenerateKey(nil)
	cases := []struct {
		name   string
		token  string
		expect string
	}{
		{"forged", f.sign(t, f.payload(), forgedPrivate), "验签失败"},
		{"expired", f.sign(t, f.payload(func(p *core.Payload) {
			expires := f.now
			p.ExpiresAt = &expires
		})), "到期"},
		{"system mismatch", f.sign(t, f.payload(func(p *core.Payload) { p.System = "cc" })), "不一致"},
		{"empty system", f.sign(t, f.payload(func(p *core.Payload) { p.System = "" })), "system 不能为空"},
		{"unknown quota", f.sign(t, f.payload(func(p *core.Payload) { p.Quotas["unknown"] = 1 })), "白名单"},
		{"unknown feature", f.sign(t, f.payload(func(p *core.Payload) { p.Features = append(p.Features, "unknown") })), "白名单"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := f.service.Import(context.Background(), tc.token); err == nil || !strings.Contains(err.Error(), tc.expect) {
				t.Fatalf("expected %q rejection, got %v", tc.expect, err)
			}
			if _, ok := f.store.values[defaultTokenSettingKey]; ok {
				t.Fatal("rejected token must not be persisted")
			}
		})
	}
}

func TestServiceCacheRefreshAndExpirationBoundary(t *testing.T) {
	current := time.Date(2026, 9, 24, 12, 0, 0, 0, time.UTC)
	f := newFixture(t, func(c *Config) {
		c.CacheTTL = 30 * time.Second
		c.Now = func() time.Time { return current }
	})
	first := f.sign(t, f.payload(func(p *core.Payload) { p.Quotas["screen"] = 3 }))
	expires := current.Add(time.Minute)
	second := f.sign(t, f.payload(func(p *core.Payload) {
		p.LicenseID = "BASE-TEST-002"
		p.Edition = core.EditionFree
		p.Quotas["screen"] = 1
		p.ExpiresAt = &expires
	}))
	f.store.set(defaultTokenSettingKey, first)
	if status, err := f.service.GetStatus(context.Background()); err != nil || status.Quotas["screen"] != 3 {
		t.Fatalf("initial status: %+v, %v", status, err)
	}
	f.store.set(defaultTokenSettingKey, second)
	if status, _ := f.service.GetStatus(context.Background()); status.Quotas["screen"] != 3 {
		t.Fatalf("cache should be reused inside TTL: %+v", status)
	}
	current = current.Add(31 * time.Second)
	if status, _ := f.service.GetStatus(context.Background()); status.Quotas["screen"] != 1 || status.LicenseID != "BASE-TEST-002" {
		t.Fatalf("cache should refresh after TTL: %+v", status)
	}
	current = expires // expiresAt == now is already expired.
	status, err := f.service.GetStatus(context.Background())
	if err != nil || status.Valid || !status.Expired {
		t.Fatalf("expiration boundary must fail closed: %+v, %v", status, err)
	}
}

func TestGuardRunsBeforeAuthAndKeepsActivationPathsPublic(t *testing.T) {
	gin.SetMode(gin.TestMode)
	patterns, err := normalizePatterns(nil)
	if err != nil {
		t.Fatal(err)
	}
	if isPublicPath("/api/auth/../business", patterns) {
		t.Fatal("cleaned auth path traversal must not inherit public status")
	}
	f := newFixture(t)
	authCalls := 0
	auth := func(c *gin.Context) {
		authCalls++
		if c.GetHeader("Authorization") != "Bearer sso-token" {
			c.AbortWithStatus(http.StatusUnauthorized)
			return
		}
		c.Next()
	}
	engine := gin.New()
	api := engine.Group("/api", APIGuard(f.service)...)
	protected := api.Group("", auth)
	protected.GET("/business", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.GET("/auth/sso/callback", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.GET("/license/status", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.POST("/license/import", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.GET("/setup/status", func(c *gin.Context) { c.Status(http.StatusOK) })

	response := perform(engine, http.MethodGet, "/api/business", true)
	if response.Code != http.StatusForbidden || !strings.Contains(response.Body.String(), "B0520") || authCalls != 0 {
		t.Fatalf("license guard must run before auth: code=%d body=%s authCalls=%d", response.Code, response.Body.String(), authCalls)
	}
	for _, path := range []string{"/api/auth/sso/callback", "/api/license/status", "/api/setup/status"} {
		if got := perform(engine, http.MethodGet, path, true); got.Code != http.StatusOK {
			t.Fatalf("public path %s blocked: %d %s", path, got.Code, got.Body.String())
		}
	}
	if got := perform(engine, http.MethodPost, "/api/license/import", true); got.Code != http.StatusOK {
		t.Fatalf("license import path blocked: %d %s", got.Code, got.Body.String())
	}
	if authCalls != 0 {
		t.Fatal("public SSO/license/setup paths must not require auth")
	}
}

func TestQuotaGateCoversCreateImportCopyDeriveAndClipPage(t *testing.T) {
	f := newFixture(t, func(c *Config) {
		c.ResourceCounters = map[string]ResourceCounter{
			"screen": ResourceCounterFunc(func(context.Context, string) (int64, error) { return 1, nil }),
		}
	})
	f.store.set(defaultTokenSettingKey, f.sign(t, f.payload()))
	engine := guardedEngine(f.service)
	for _, path := range []string{"/api/screens", "/api/screens/import", "/api/screens/1/copy", "/api/screens/1/derive"} {
		if got := perform(engine, http.MethodPost, path, false); got.Code != http.StatusOK {
			t.Fatalf("quota route %s should pass below limit: %d %s", path, got.Code, got.Body.String())
		}
	}

	f.service.markQuotaHealthy()
	f.service.config.ResourceCounters["screen"] = ResourceCounterFunc(func(context.Context, string) (int64, error) { return 2, nil })
	engine = guardedEngine(f.service)
	for _, path := range []string{"/api/screens", "/api/screens/import", "/api/screens/1/copy", "/api/screens/1/derive"} {
		if got := perform(engine, http.MethodPost, path, false); got.Code == http.StatusOK {
			t.Fatalf("quota route %s bypassed limit", path)
		}
	}

	ctx := quota.WithLimits(context.Background(), quota.Limits{"screen": 2})
	page := pagex.NewPageResult([]int{1, 2, 3, 4}, 4, pagex.Page{Page: 1, PageSize: 10})
	ClipPage(ctx, "screen", &page, pagex.Page{Page: 1, PageSize: 10})
	if len(page.List) != 2 || page.Total != 2 || page.QuotaLimit != 2 {
		t.Fatalf("ClipPage did not enforce license window: %+v", page)
	}
}

func TestQuotaMissingCounterPolicies(t *testing.T) {
	f := newFixture(t)
	f.store.set(defaultTokenSettingKey, f.sign(t, f.payload()))

	f.service.config.QuotaFailurePolicy = quota.FailurePolicyFailClosed
	if got := perform(guardedEngine(f.service), http.MethodPost, "/api/screens", false); got.Code == http.StatusOK {
		t.Fatal("fail-closed policy must reject missing counter")
	}

	f.service.config.QuotaFailurePolicy = quota.FailurePolicyDegraded
	got := perform(guardedEngine(f.service), http.MethodPost, "/api/screens", false)
	if got.Code != http.StatusOK || got.Header().Get(quota.DegradedHeader) != "degraded" {
		t.Fatalf("degraded policy must pass with explicit header: %d %q", got.Code, got.Header().Get(quota.DegradedHeader))
	}
	status, err := f.service.GetStatus(context.Background())
	if err != nil || status.QuotaStatus != "degraded" || status.QuotaError == "" {
		t.Fatalf("degraded state must be queryable: %+v, %v", status, err)
	}
}

type fakeFeatures map[string]bool

func (f fakeFeatures) IsEnabled(name string) bool {
	if value, ok := f[name]; ok {
		return value
	}
	return f["feature."+strings.TrimPrefix(name, "feature.")]
}

func TestEntitlementCheckerCombinesDBAndLicense(t *testing.T) {
	f := newFixture(t)
	f.store.set(defaultTokenSettingKey, f.sign(t, f.payload()))
	checker := NewEntitlementChecker(fakeFeatures{"feature.screen_export": true}, f.service)
	if enabled, err := checker.Check(context.Background(), "screen_export"); err != nil || !enabled {
		t.Fatalf("DB AND license should enable: %v, %v", enabled, err)
	}
	if NewEntitlementChecker(fakeFeatures{}, f.service).IsEnabled("screen_export") {
		t.Fatal("DB disabled must keep feature disabled")
	}
	if NewEntitlementChecker(fakeFeatures{"screen_export": true}, statusProviderFunc(func(context.Context) (*LicenseStatus, error) {
		return &LicenseStatus{Valid: true}, nil
	})).IsEnabled("screen_export") {
		t.Fatal("missing license feature must keep feature disabled")
	}
	if !NewEntitlementChecker(fakeFeatures{"screen_export": true}, nil).IsEnabled("screen_export") {
		t.Fatal("host without License provider must still support DB-only features")
	}
}

func TestDisabledModuleDoesNotRegisterLicenseGuard(t *testing.T) {
	module := NewModule(Config{})
	injector := do.New()
	do.ProvideValue(injector, feature.NewManager(nil))
	if err := module.RegisterDI(injector, nil); err != nil {
		t.Fatal(err)
	}
	if module.GuardAPI(injector) != nil {
		t.Fatal("disabled module must not affect existing auth")
	}
	if _, err := do.Invoke[LicenseProvider](injector); err == nil {
		t.Fatal("disabled module must not expose a LicenseProvider")
	}
	checker, err := do.Invoke[EntitlementChecker](injector)
	if err != nil || checker == nil {
		t.Fatalf("disabled module may still expose DB-only entitlement checker: %v", err)
	}
}

func TestNewServiceCanBootstrapPublicKeyFromSetting(t *testing.T) {
	f := newFixture(t, func(c *Config) { c.PublicKey = "" })
	if _, err := f.service.Import(context.Background(), f.sign(t, f.payload())); err == nil {
		t.Fatal("import without public key should fail")
	}
	if err := f.service.UpdatePublicKey(context.Background(), base64.StdEncoding.EncodeToString(f.public)); err != nil {
		t.Fatal(err)
	}
	if status, err := f.service.Import(context.Background(), f.sign(t, f.payload())); err != nil || !status.Valid {
		t.Fatalf("public key setting import failed: %+v, %v", status, err)
	}
}

func guardedEngine(service *LicenseService) *gin.Engine {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	api := engine.Group("/api", APIGuard(service)...)
	api.POST("/screens", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.POST("/screens/import", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.POST("/screens/:id/copy", func(c *gin.Context) { c.Status(http.StatusOK) })
	api.POST("/screens/:id/derive", func(c *gin.Context) { c.Status(http.StatusOK) })
	return engine
}

func perform(engine *gin.Engine, method, path string, withAuth bool) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, nil)
	if withAuth {
		request.Header.Set("Authorization", "Bearer sso-token")
	}
	response := httptest.NewRecorder()
	engine.ServeHTTP(response, request)
	return response
}
