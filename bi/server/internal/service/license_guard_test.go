package service

import (
	"context"
	"encoding/base64"
	"strings"
	"testing"
	"time"

	"kama/backend/pkg/license"
)

func signV2(t *testing.T, f *licenseFixture, id string, seq int64, expires *time.Time) string {
	t.Helper()
	p := &license.Payload{
		System: "bi", LicenseID: id, Edition: "professional", Licensee: "测试客户",
		IssuedAt: time.Now(), ExpiresAt: expires,
	}
	token, _, err := license.SignV2(f.priv, p, seq)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func TestLicenseAntiDowngrade(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()

	newer := signV2(t, f, "LIC-SEQ-10", 10, nil)
	if _, err := f.svc.Import(ctx, newer, "admin", ""); err != nil {
		t.Fatalf("seq=10 导入失败: %v", err)
	}
	// 更旧 seq 重放拒绝。
	older := signV2(t, f, "LIC-SEQ-9", 9, nil)
	if _, err := f.svc.Import(ctx, older, "admin", ""); err == nil || !strings.Contains(err.Error(), "低于已见最高") {
		t.Fatalf("旧 seq 应拒绝，实际: %v", err)
	}
	// 同 seq 同原文幂等允许。
	if _, err := f.svc.Import(ctx, newer, "admin", ""); err != nil {
		t.Fatalf("同 seq 幂等重导入应允许: %v", err)
	}
	// 同 seq 不同内容拒绝。
	sameSeqDiff := signV2(t, f, "LIC-SEQ-10B", 10, nil)
	if _, err := f.svc.Import(ctx, sameSeqDiff, "admin", ""); err == nil {
		t.Fatal("同 seq 不同内容应拒绝")
	}
	// V1 旧格式重放拒绝。
	v1 := f.sign(t, &license.Payload{System: "bi", LicenseID: "LIC-V1-OLD"})
	if _, err := f.svc.Import(ctx, v1, "admin", ""); err == nil || !strings.Contains(err.Error(), "旧格式") {
		t.Fatalf("V2 后 V1 重放应拒绝，实际: %v", err)
	}
	// 更高 seq 正常续期导入。
	next := signV2(t, f, "LIC-SEQ-11", 11, nil)
	st, err := f.svc.Import(ctx, next, "admin", "")
	if err != nil || !st.Valid || st.Seq != 11 {
		t.Fatalf("seq=11 续期导入异常: %+v err=%v", st, err)
	}
	// 库中授权被手工回滚为旧 token：状态构建拒绝（高水位仍在）。
	f.store.kv[licenseTokenKey] = older
	f.svc.InvalidateCache()
	st, err = f.svc.GetStatus(ctx)
	if err != nil || st.Valid || !strings.Contains(st.Message, "拒绝") {
		t.Fatalf("手工回滚旧授权状态应拒绝: %+v err=%v", st, err)
	}
}

func TestLicenseClockHighWater(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()
	base := time.Date(2026, 12, 28, 12, 0, 0, 0, time.UTC)
	expires := base.Add(24 * time.Hour)
	// 用注入时钟重建服务（同一 store/公钥）。
	now := base
	svc := NewLicenseService(f.store, base64.StdEncoding.EncodeToString(f.pub), "bi", nil,
		shadowRegistry(), false, false, WithNowFunc(func() time.Time { return now }), WithExpiryGraceDays(0))
	p := &license.Payload{
		System: "bi", LicenseID: "LIC-CLOCK", Edition: "professional", Licensee: "测试客户",
		IssuedAt: base.Add(-time.Hour), ExpiresAt: &expires,
	}
	token, _, err := license.SignV2(f.priv, p, 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Import(ctx, token, "admin", ""); err != nil {
		t.Fatalf("导入失败: %v", err)
	}
	// 时钟推进到过期后：状态过期，高水位记录。
	now = base.Add(48 * time.Hour)
	svc.InvalidateCache()
	st, err := svc.GetStatus(ctx)
	if err != nil || st.Valid || !st.Expired {
		t.Fatalf("过期后应无效: %+v err=%v", st, err)
	}
	// 时钟回拨到过期前：高水位使过期判断不回退，仍过期。
	now = base
	svc.InvalidateCache()
	st, err = svc.GetStatus(ctx)
	if err != nil || st.Valid || !st.Expired {
		t.Fatalf("回拨后仍应过期（高水位）: %+v err=%v", st, err)
	}
	if st.ClockHighWater == nil || !st.ClockHighWater.After(expires) {
		t.Fatalf("高水位应已记录: %v", st.ClockHighWater)
	}
}

func TestLicenseRevokedList(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()
	token := signV2(t, f, "LIC-REVOKED", 3, nil)
	if err := f.svc.UpdateRevokedLicenseIDs(ctx, []string{"LIC-REVOKED", "LIC-REVOKED", " "}, "admin", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.Import(ctx, token, "admin", ""); err == nil || !strings.Contains(err.Error(), "吊销") {
		t.Fatalf("吊销清单内授权应拒绝导入，实际: %v", err)
	}
	// 清空清单后可导入；再次加入清单后状态无效。
	if err := f.svc.UpdateRevokedLicenseIDs(ctx, nil, "admin", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.Import(ctx, token, "admin", ""); err != nil {
		t.Fatalf("清空清单后应可导入: %v", err)
	}
	if err := f.svc.UpdateRevokedLicenseIDs(ctx, []string{"LIC-REVOKED"}, "admin", ""); err != nil {
		t.Fatal(err)
	}
	st, err := f.svc.GetStatus(ctx)
	if err != nil || st.Valid || !st.Revoked {
		t.Fatalf("吊销后状态应无效: %+v err=%v", st, err)
	}
}
