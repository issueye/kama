package middleware

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"bi/internal/service"
	adminentity "kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/license"
)

type fakeStore struct{ kv map[string]string }

func (f *fakeStore) GetAll(_ context.Context, _ string) ([]adminentity.SysSetting, error) {
	return nil, nil
}
func (f *fakeStore) GetByKey(_ context.Context, key string) (*adminentity.SysSetting, error) {
	v, ok := f.kv[key]
	if !ok {
		return nil, nil
	}
	return &adminentity.SysSetting{Key: key, Value: v}, nil
}
func (f *fakeStore) SaveMap(_ context.Context, kvs map[string]string) error {
	for k, v := range kvs {
		f.kv[k] = v
	}
	return nil
}

// 宽限内业务与投放均放行；宽限后两者均 403 且带续期引导（决策 D8=C）。
func TestLicenseGraceGateAndPublish(t *testing.T) {
	gin.SetMode(gin.TestMode)
	pub, priv, _ := ed25519.GenerateKey(nil)
	store := &fakeStore{kv: map[string]string{}}
	// quotaShadow=true 跳过注册表合并，本用例只验过期门禁。
	svc := service.NewLicenseService(store, base64.StdEncoding.EncodeToString(pub), "bi", nil, nil, true, false)

	signExpired := func(daysAgo int, seq int64) string {
		issued := time.Now().AddDate(0, 0, -daysAgo-90)
		expires := time.Now().AddDate(0, 0, -daysAgo)
		p := &license.Payload{
			System: "bi", LicenseID: "LIC-GRACE", Edition: "professional", Licensee: "测试",
			IssuedAt: issued, ExpiresAt: &expires,
		}
		token, _, err := license.SignV2(priv, p, seq)
		if err != nil {
			t.Fatal(err)
		}
		return token
	}
	run := func(path string) (int, string) {
		r := gin.New()
		r.Use(License(svc))
		r.GET("/*any", func(c *gin.Context) { c.String(http.StatusOK, "ok") })
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		return w.Code, w.Body.String()
	}

	// 宽限内（过期 10 天，宽限 30）：导入允许，业务与投放放行，状态带宽限字段。
	st, err := svc.Import(context.Background(), signExpired(10, 1), "admin", "")
	if err != nil || !st.Valid || !st.GracePeriod || st.GraceRemainingDays <= 0 {
		t.Fatalf("宽限内导入/状态异常: %+v err=%v", st, err)
	}
	if code, _ := run("/api/screens"); code != http.StatusOK {
		t.Fatalf("宽限内业务接口应放行，实际 %d", code)
	}
	if code, _ := run("/api/publish/screens/x/view"); code != http.StatusOK {
		t.Fatalf("宽限内投放应放行，实际 %d", code)
	}

	// 宽限后（过期 60 天）：新 seq 导入被拒；把库中授权换成宽限后授权后门禁与投放均 403。
	if _, err := svc.Import(context.Background(), signExpired(60, 2), "admin", ""); err == nil {
		t.Fatal("宽限后授权导入应拒绝")
	}
	store.kv["license.token"] = signExpired(60, 2)
	svc.InvalidateCache()
	if code, body := run("/api/screens"); code != http.StatusForbidden || !strings.Contains(body, "宽限") {
		t.Fatalf("宽限后业务接口应 403+续期引导，实际 %d %s", code, body)
	}
	if code, body := run("/api/publish/screens/x/view"); code != http.StatusForbidden || !strings.Contains(body, "B0520") {
		t.Fatalf("宽限后投放应同步 403，实际 %d %s", code, body)
	}
	// 自救入口仍放行。
	if code, _ := run("/api/license"); code != http.StatusOK {
		t.Fatalf("授权自救入口应放行，实际 %d", code)
	}
}
