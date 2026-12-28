// v2_test.go 覆盖 P3-3/P3-2 格式硬化：V2 域分离签名、kid/seq、多公钥验签、
// 解析大小上限/重复键/未知字段拒绝，以及 V1 存量兼容。
package license

import (
	"crypto/ed25519"
	"encoding/base64"
	"strings"
	"testing"
)

func TestSignV2VerifyRoundtrip(t *testing.T) {
	priv, pub := newKeypair(t)
	p := basePayload()
	token, payloadBytes, err := SignV2(priv, p, 42)
	if err != nil {
		t.Fatalf("SignV2 失败: %v", err)
	}
	if !strings.HasPrefix(token, MagicV2+".") {
		t.Fatalf("V2 token 首段应为 %s: %s", MagicV2, token)
	}
	if p.V != FormatVersionV2 || p.Kid != KeyID(pub) || p.Seq != 42 {
		t.Fatalf("SignV2 应写入 v/kid/seq: %+v", p)
	}
	// kid/seq 在载荷尾部（omitempty 尾部追加，V1 布局不变）。
	if !strings.HasSuffix(string(payloadBytes), `"kid":"`+KeyID(pub)+`","seq":42}`) {
		t.Fatalf("kid/seq 应在载荷尾部: %s", payloadBytes)
	}
	got, err := Verify(pub, token)
	if err != nil {
		t.Fatalf("V2 验签失败: %v", err)
	}
	if got.Kid != KeyID(pub) || got.Seq != 42 || got.LicenseID != p.LicenseID {
		t.Fatalf("V2 往返字段不一致: %+v", got)
	}
	// 域分离：把 V2 token 首段换成 V1（或反之）必须失败，签名不可跨格式重放。
	parts := strings.Split(token, ".")
	if _, err := Verify(pub, Magic+"."+parts[1]+"."+parts[2]); err == nil {
		t.Fatal("V2 签名以 V1 格式重放应失败")
	}
	v1 := mustSign(t, priv, basePayload())
	v1parts := strings.Split(v1, ".")
	if _, err := Verify(pub, MagicV2+"."+v1parts[1]+"."+v1parts[2]); err == nil {
		t.Fatal("V1 签名以 V2 格式重放应失败")
	}
	// seq 非正拒绝签发。
	if _, _, err := SignV2(priv, basePayload(), 0); err == nil {
		t.Fatal("seq=0 应拒绝 V2 签发")
	}
}

func TestVerifyAnyRotationOverlap(t *testing.T) {
	oldPriv, oldPub := newKeypair(t)
	newPriv, newPub := newKeypair(t)
	// 旧钥 V1 存量 + 旧钥 V2 + 新钥 V2：轮换后登记 [新, 旧] 全部可验。
	v1Old := mustSign(t, oldPriv, basePayload())
	v2Old, _, err := SignV2(oldPriv, basePayload(), 7)
	if err != nil {
		t.Fatal(err)
	}
	p2 := basePayload()
	p2.LicenseID = "BI-NEW-0002"
	v2New, _, err := SignV2(newPriv, p2, 8)
	if err != nil {
		t.Fatal(err)
	}
	pubs := []ed25519.PublicKey{newPub, oldPub}
	for name, tok := range map[string]string{"V1旧钥": v1Old, "V2旧钥": v2Old, "V2新钥": v2New} {
		got, matched, err := VerifyAny(pubs, tok)
		if err != nil {
			t.Fatalf("%s 多钥验签失败: %v", name, err)
		}
		_ = got
		want := oldPub
		if name == "V2新钥" {
			want = newPub
		}
		if !matched.Equal(want) {
			t.Fatalf("%s 命中公钥错误", name)
		}
	}
	// 只登记新钥时旧钥授权失败（证明多钥清单是轮换不中断的前提）。
	if _, _, err := VerifyAny([]ed25519.PublicKey{newPub}, v2Old); err == nil {
		t.Fatal("未登记旧钥时旧授权应验签失败")
	}
	// kid 绑钥：新钥签的载荷把 kid 改成旧钥 kid 后重签（私钥仍新钥）应失败——
	// kid 与实际验签钥不一致即拒绝，哪怕签名本身有效。
	p3 := basePayload()
	p3.V = FormatVersionV2
	p3.Kid = KeyID(oldPub)
	p3.Seq = 9
	forgedKid, _, err := Sign(newPriv, p3)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := VerifyAny(pubs, forgedKid); err == nil {
		t.Fatal("kid 与验签钥不一致应拒绝")
	}
}

func TestParseHardening(t *testing.T) {
	priv, pub := newKeypair(t)
	good := mustSign(t, priv, basePayload())
	parts := strings.Split(good, ".")

	signRaw := func(raw string) string {
		sig := ed25519.Sign(priv, []byte(raw))
		return Magic + "." + base64.RawURLEncoding.EncodeToString([]byte(raw)) + "." +
			base64.RawURLEncoding.EncodeToString(sig)
	}
	// 重复键（签名有效也拒绝）。
	dup := `{"v":1,"licenseId":"A","licenseId":"B","edition":"professional","licensee":"x","issuedAt":"2026-09-01T00:00:00Z","expiresAt":null}`
	if _, err := Verify(pub, signRaw(dup)); err == nil || !strings.Contains(err.Error(), "重复键") {
		t.Fatalf("重复键应拒绝，实际: %v", err)
	}
	// 嵌套 quotas 重复键同样拒绝。
	dupNested := `{"v":1,"licenseId":"A","edition":"professional","licensee":"x","quotas":{"screen":1,"screen":2},"issuedAt":"2026-09-01T00:00:00Z","expiresAt":null}`
	if _, err := Verify(pub, signRaw(dupNested)); err == nil || !strings.Contains(err.Error(), "重复键") {
		t.Fatalf("嵌套重复键应拒绝，实际: %v", err)
	}
	// 未知字段拒绝。
	unknown := `{"v":1,"licenseId":"A","edition":"professional","licensee":"x","issuedAt":"2026-09-01T00:00:00Z","expiresAt":null,"backdoor":true}`
	if _, err := Verify(pub, signRaw(unknown)); err == nil || !strings.Contains(err.Error(), "解析失败") {
		t.Fatalf("未知字段应拒绝，实际: %v", err)
	}
	// 大小上限：超长文本与超大载荷。
	if _, _, err := Parse(strings.Repeat("A", MaxTokenBytes+1)); err == nil || !strings.Contains(err.Error(), "大小上限") {
		t.Fatalf("超长 token 应拒绝，实际: %v", err)
	}
	big := Magic + "." + base64.RawURLEncoding.EncodeToString([]byte(strings.Repeat(" ", MaxPayloadBytes+1))) + "." + parts[2]
	if _, _, err := Parse(big); err == nil || !strings.Contains(err.Error(), "大小上限") {
		t.Fatalf("超大载荷应拒绝，实际: %v", err)
	}
	// 签名长度固定。
	shortSig := Magic + "." + parts[1] + "." + base64.RawURLEncoding.EncodeToString([]byte("short"))
	if _, err := Verify(pub, shortSig); err == nil || !strings.Contains(err.Error(), "签名长度") {
		t.Fatalf("签名长度错误应拒绝，实际: %v", err)
	}
	// V1 载荷携带 kid/seq 拒绝（字段只属于 V2）。
	p := basePayload()
	p.Kid = KeyID(pub)
	p.Seq = 1
	if _, err := Verify(pub, mustSign(t, priv, p)); err == nil || !strings.Contains(err.Error(), "不得携带") {
		t.Fatalf("V1 携带 kid/seq 应拒绝，实际: %v", err)
	}
}
