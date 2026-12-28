package service

import (
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"testing"
	"time"

	"kama/backend/pkg/license"
)

// 轮换重叠期：旧钥 V1/V2 授权在换主钥后靠附加清单继续可验，新钥 V2 可导入。
func TestLicenseMultiKeyRotation(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()

	// 旧钥（fixture 主钥）签 V1 与 V2。
	v1Old := f.sign(t, &license.Payload{System: "bi", LicenseID: "LIC-OLD-V1"})
	v2OldPayload := &license.Payload{
		System: "bi", LicenseID: "LIC-OLD-V2", Edition: "professional",
		Licensee: "测试客户", IssuedAt: time.Now(),
	}
	v2Old, _, err := license.SignV2(f.priv, v2OldPayload, 5)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.Import(ctx, v1Old, "admin", ""); err != nil {
		t.Fatalf("V1 旧授权导入失败: %v", err)
	}

	// 轮换：新钥设为主公钥，旧主钥应自动保留进附加清单。
	newPub, newPriv, _ := ed25519.GenerateKey(nil)
	if err := f.svc.UpdatePublicKey(ctx, base64.StdEncoding.EncodeToString(newPub), "admin", ""); err != nil {
		t.Fatalf("换主钥失败: %v", err)
	}
	primary, additional, fps, err := f.svc.PublicKeys(ctx)
	if err != nil || primary != base64.StdEncoding.EncodeToString(newPub) || len(additional) != 1 || len(fps) != 2 {
		t.Fatalf("换钥后清单异常: primary=%q additional=%v fps=%v err=%v", primary, additional, fps, err)
	}
	if additional[0] != base64.StdEncoding.EncodeToString(f.pub) {
		t.Fatalf("旧主钥未保留进附加清单: %v", additional)
	}

	// 存量 V1 状态仍有效（附加旧钥验签），命中指纹为旧钥。
	st, err := f.svc.GetStatus(ctx)
	if err != nil || !st.Valid || st.LicenseID != "LIC-OLD-V1" {
		t.Fatalf("轮换后存量 V1 应继续有效: %+v err=%v", st, err)
	}
	if st.MatchedKeyFingerprint != shortFingerprint(f.pub) {
		t.Fatalf("命中指纹应为旧钥: %s", st.MatchedKeyFingerprint)
	}
	// 旧钥 V2 可导入（kid 选附加钥）。
	st, err = f.svc.Import(ctx, v2Old, "admin", "")
	if err != nil || !st.Valid || st.Kid != license.KeyID(f.pub) || st.Seq != 5 {
		t.Fatalf("旧钥 V2 导入异常: %+v err=%v", st, err)
	}
	// 新钥 V2 可导入。
	v2NewPayload := &license.Payload{
		System: "bi", LicenseID: "LIC-NEW-V2", Edition: "professional",
		Licensee: "测试客户", IssuedAt: time.Now(),
	}
	v2New, _, err := license.SignV2(newPriv, v2NewPayload, 6)
	if err != nil {
		t.Fatal(err)
	}
	st, err = f.svc.Import(ctx, v2New, "admin", "")
	if err != nil || !st.Valid || st.MatchedKeyFingerprint != shortFingerprint(newPub) {
		t.Fatalf("新钥 V2 导入异常: %+v err=%v", st, err)
	}

	// 彻底移除旧钥：同主钥 + 空附加清单；此后旧钥授权验签失败。
	empty := []string{}
	if err := f.svc.UpdatePublicKeys(ctx, base64.StdEncoding.EncodeToString(newPub), &empty, "admin", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.Import(ctx, v2Old, "admin", ""); err == nil {
		t.Fatal("移除旧钥后旧授权应验签失败")
	}
	// 非法附加条目整请求拒绝。
	bad := []string{"!!!not-base64!!!"}
	if err := f.svc.UpdatePublicKeys(ctx, base64.StdEncoding.EncodeToString(newPub), &bad, "admin", ""); err == nil {
		t.Fatal("非法附加公钥应拒绝")
	}
}
