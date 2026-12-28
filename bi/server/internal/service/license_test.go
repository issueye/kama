package service

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"strings"
	"testing"
	"time"

	adminentity "kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/license"
)

// fakeSettingStore 是 SettingStore 的内存实现，供 LicenseService 单测。
type fakeSettingStore struct{ kv map[string]string }

func newFakeStore() *fakeSettingStore { return &fakeSettingStore{kv: map[string]string{}} }

func (f *fakeSettingStore) GetAll(_ context.Context, _ string) ([]adminentity.SysSetting, error) {
	out := make([]adminentity.SysSetting, 0, len(f.kv))
	for k, v := range f.kv {
		out = append(out, adminentity.SysSetting{Key: k, Value: v})
	}
	return out, nil
}

func (f *fakeSettingStore) GetByKey(_ context.Context, key string) (*adminentity.SysSetting, error) {
	v, ok := f.kv[key]
	if !ok {
		return nil, nil
	}
	return &adminentity.SysSetting{Key: key, Value: v}, nil
}

func (f *fakeSettingStore) SaveMap(_ context.Context, kvs map[string]string) error {
	for k, v := range kvs {
		f.kv[k] = v
	}
	return nil
}

type licenseFixture struct {
	svc   *LicenseService
	store *fakeSettingStore
	priv  ed25519.PrivateKey
	pub   ed25519.PublicKey
}

func newLicenseFixture(t *testing.T) *licenseFixture {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatalf("生成密钥失败: %v", err)
	}
	store := newFakeStore()
	svc := NewLicenseService(store, base64.StdEncoding.EncodeToString(pub), "bi", nil, shadowRegistry(), false, false)
	return &licenseFixture{svc: svc, store: store, priv: priv, pub: pub}
}

func (f *licenseFixture) sign(t *testing.T, p *license.Payload) string {
	t.Helper()
	if p.V == 0 {
		p.V = 1
	}
	if p.LicenseID == "" {
		p.LicenseID = "LIC-TEST-0001"
	}
	if p.Edition == "" {
		p.Edition = "professional"
	}
	if p.IssuedAt.IsZero() {
		p.IssuedAt = time.Now()
	}
	token, _, err := license.Sign(f.priv, p)
	if err != nil {
		t.Fatalf("签发失败: %v", err)
	}
	return token
}

func TestLicenseServiceNoToken(t *testing.T) {
	f := newLicenseFixture(t)
	st, err := f.svc.GetStatus(context.Background())
	if err != nil {
		t.Fatalf("GetStatus 失败: %v", err)
	}
	if st.Valid {
		t.Fatalf("无授权不应 Valid")
	}
	if len(st.Fingerprint) != 32 {
		t.Errorf("机器指纹应为 32 位 hex，实际 %q", st.Fingerprint)
	}
}

func TestLicenseServiceImportValid(t *testing.T) {
	f := newLicenseFixture(t)
	token := f.sign(t, &license.Payload{
		System: "bi", Licensee: "测试客户",
		Quotas: map[string]int{"screen": 10}, Features: []string{"script_engine"},
	})
	st, err := f.svc.Import(context.Background(), token, "admin", "127.0.0.1")
	if err != nil {
		t.Fatalf("导入失败: %v", err)
	}
	if !st.Valid || st.LicenseID != "LIC-TEST-0001" || st.Quotas["screen"] != 10 {
		t.Fatalf("导入状态异常: %+v", st)
	}
	if st.KeyFP == "" || !st.KeyExists {
		t.Errorf("公钥指纹缺失: %+v", st)
	}
}

func TestLicenseServiceImportRejects(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()

	// 伪造签名：另一把私钥签的授权。
	_, otherPriv, _ := ed25519.GenerateKey(nil)
	forged, _, err := license.Sign(otherPriv, &license.Payload{
		V: 1, System: "bi", LicenseID: "LIC-FORGED", Edition: "enterprise", IssuedAt: time.Now(),
	})
	if err != nil {
		t.Fatalf("签发伪造授权失败: %v", err)
	}
	if _, err := f.svc.Import(ctx, forged, "admin", ""); err == nil {
		t.Errorf("伪造签名应拒绝导入")
	}

	// 过期授权。
	past := time.Now().Add(-time.Hour)
	expired := f.sign(t, &license.Payload{System: "bi", ExpiresAt: &past})
	if _, err := f.svc.Import(ctx, expired, "admin", ""); err == nil {
		t.Errorf("过期授权应拒绝导入")
	}

	// 系统不匹配。
	other := f.sign(t, &license.Payload{System: "other-product"})
	if _, err := f.svc.Import(ctx, other, "admin", ""); err == nil {
		t.Errorf("系统不匹配应拒绝导入")
	}

	// 空 system 通用授权放行。
	generic := f.sign(t, &license.Payload{})
	if _, err := f.svc.Import(ctx, generic, "admin", ""); err != nil {
		t.Errorf("通用授权应放行: %v", err)
	}
}

func TestLicenseServiceUpdatePublicKey(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()
	if err := f.svc.UpdatePublicKey(ctx, "!!!not-base64!!!", "admin", ""); err == nil {
		t.Errorf("非法 base64 公钥应拒绝")
	}
	short := base64.StdEncoding.EncodeToString([]byte("short"))
	if err := f.svc.UpdatePublicKey(ctx, short, "admin", ""); err == nil {
		t.Errorf("长度不足的公钥应拒绝")
	}
	newPub, _, _ := ed25519.GenerateKey(nil)
	encoded := base64.StdEncoding.EncodeToString(newPub)
	if err := f.svc.UpdatePublicKey(ctx, encoded, "admin", ""); err != nil {
		t.Fatalf("更新公钥失败: %v", err)
	}
	// DB 公钥优先于配置默认。
	got, err := f.svc.resolvePublicKey(ctx)
	if err != nil || got != encoded {
		t.Errorf("resolvePublicKey = %q, %v；期望 DB 值", got, err)
	}
}

func TestLicenseServiceCheckQuota(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()

	// 无授权：B0520。
	if err := f.svc.CheckQuota(ctx, "screen", 0); err == nil || !strings.Contains(err.Error(), "B0520") {
		t.Errorf("无授权 CheckQuota = %v，期望 B0520", err)
	}

	token := f.sign(t, &license.Payload{
		System: "bi",
		Quotas: map[string]int{"screen": 2, "member": -1},
	})
	if _, err := f.svc.Import(ctx, token, "admin", ""); err != nil {
		t.Fatalf("导入失败: %v", err)
	}
	if err := f.svc.CheckQuota(ctx, "screen", 1); err != nil {
		t.Errorf("未达上限应放行: %v", err)
	}
	if err := f.svc.CheckQuota(ctx, "screen", 2); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Errorf("达上限应 B0540，实际 %v", err)
	}
	if err := f.svc.CheckQuota(ctx, "member", 100000); err != nil {
		t.Errorf("-1 无限应放行: %v", err)
	}
	// 缺失键跟随版本预设（professional dataset=50），不再是不限。
	if err := f.svc.CheckQuota(ctx, "dataset", 49); err != nil {
		t.Errorf("缺失键预设内应放行: %v", err)
	}
	if err := f.svc.CheckQuota(ctx, "dataset", 50); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Errorf("缺失键达预设上限应 B0540，实际 %v", err)
	}
	// 未登记的配额键 fail-closed。
	if err := f.svc.CheckQuota(ctx, "bogus", 0); err == nil {
		t.Errorf("未登记配额键应拒绝")
	}
}

func TestLicenseServiceCacheInvalidation(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()
	st, _ := f.svc.GetStatus(ctx)
	if st.Valid {
		t.Fatalf("初始不应 Valid")
	}
	token := f.sign(t, &license.Payload{System: "bi"})
	if _, err := f.svc.Import(ctx, token, "admin", ""); err != nil {
		t.Fatalf("导入失败: %v", err)
	}
	st, _ = f.svc.GetStatus(ctx)
	if !st.Valid {
		t.Fatalf("导入后缓存应失效并 Valid")
	}
}
