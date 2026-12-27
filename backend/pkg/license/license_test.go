// license_test.go 覆盖签发-验签往返、防篡改、结构校验与签发侧闸门。
// 所有测试自备临时密钥（ed25519.GenerateKey），绝不依赖仓库 keys/ 目录的真实私钥。
package license

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"
)

// newKeypair 每个用例独立生成密钥，避免用例间共享可变状态。
func newKeypair(t *testing.T) (ed25519.PrivateKey, ed25519.PublicKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("生成测试密钥失败: %v", err)
	}
	return priv, pub
}

// basePayload 返回一份完全合法的专业版载荷，各用例在其上做单项变异。
func basePayload() *Payload {
	issued := time.Date(2026, 9, 1, 0, 0, 0, 0, time.UTC)
	expires := time.Date(2027, 9, 1, 0, 0, 0, 0, time.UTC)
	return &Payload{
		V:         FormatVersion,
		System:    "bi",
		LicenseID: "BI-7K2M-4XQ9-2026-0001",
		Edition:   EditionProfessional,
		Licensee:  "杭州云启科技有限公司",
		Quotas:    map[string]int{"screen": 100},
		Features:  []string{"script_engine", "http_datasource"},
		IssuedAt:  issued,
		ExpiresAt: &expires,
	}
}

func mustSign(t *testing.T, priv ed25519.PrivateKey, p *Payload) string {
	t.Helper()
	token, _, err := Sign(priv, p)
	if err != nil {
		t.Fatalf("签名失败: %v", err)
	}
	return token
}

// TestSignVerifyRoundtrip 验证签发→验签往返字段一致，且格式严格符合契约。
func TestSignVerifyRoundtrip(t *testing.T) {
	priv, pub := newKeypair(t)
	p := basePayload()
	token := mustSign(t, priv, p)

	parts := strings.Split(token, ".")
	if len(parts) != 3 || parts[0] != Magic {
		t.Fatalf("token 应为三段且首段为 %s: %s", Magic, token)
	}
	// RawURLEncoding 无填充：任何一段出现 '=' 都意味着编码器用错。
	for i, seg := range parts[1:] {
		if strings.Contains(seg, "=") {
			t.Errorf("第 %d 段含 padding '='，违背 RawURLEncoding 契约", i+1)
		}
		if strings.ContainsAny(seg, "+/") {
			t.Errorf("第 %d 段含标准 base64 字符 +/，应为 base64url", i+1)
		}
	}

	got, err := Verify(pub, token)
	if err != nil {
		t.Fatalf("验签失败: %v", err)
	}
	if got.LicenseID != p.LicenseID || got.Edition != p.Edition || got.Licensee != p.Licensee {
		t.Errorf("往返字段不一致: got=%+v want=%+v", got, p)
	}
	if got.Quotas["screen"] != 100 {
		t.Errorf("配额 screen 期望 100，实际 %d", got.Quotas["screen"])
	}
	if !got.ExpiresAt.Equal(*p.ExpiresAt) {
		t.Errorf("expiresAt 往返不一致: got=%v want=%v", got.ExpiresAt, p.ExpiresAt)
	}
	// 验签成功的前提是签名对象为原始载荷字节：重编解码必须逐字节还原。
	payloadBytes, _ := base64.RawURLEncoding.DecodeString(parts[1])
	want, _ := json.Marshal(p)
	if string(payloadBytes) != string(want) {
		t.Errorf("载荷字节与 json.Marshal 不一致:\n got=%s\nwant=%s", payloadBytes, want)
	}
}

// TestVerifyRejectsTampering 任何对载荷或签名的篡改都必须被验签拦截。
func TestVerifyRejectsTampering(t *testing.T) {
	priv, pub := newKeypair(t)
	token := mustSign(t, priv, basePayload())
	parts := strings.Split(token, ".")

	// 篡改载荷首字节（'{' → '|'）：验签发生在 JSON 解析之前，必须报验签失败。
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		t.Fatalf("载荷解码失败: %v", err)
	}
	tamperedPayload := append([]byte(nil), payloadBytes...)
	tamperedPayload[0] ^= 0xFF
	tampered := Magic + "." + base64.RawURLEncoding.EncodeToString(tamperedPayload) + "." + parts[2]
	if _, err := Verify(pub, tampered); err == nil || !strings.Contains(err.Error(), "验签失败") {
		t.Errorf("篡改载荷应报验签失败，实际: %v", err)
	}

	// 篡改签名末字节：同样必须失败。
	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		t.Fatalf("签名解码失败: %v", err)
	}
	tamperedSig := append([]byte(nil), sigBytes...)
	tamperedSig[len(tamperedSig)-1] ^= 0xFF
	tampered = Magic + "." + parts[1] + "." + base64.RawURLEncoding.EncodeToString(tamperedSig)
	if _, err := Verify(pub, tampered); err == nil || !strings.Contains(err.Error(), "验签失败") {
		t.Errorf("篡改签名应报验签失败，实际: %v", err)
	}

	// 换钥攻击：用另一把私钥签"内容不同"的载荷再配原签名，必须失败。
	// 注意载荷字节必须真正变化——同内容重签得到的字节与原载荷相同，签名依然合法。
	otherPriv, _ := newKeypair(t)
	otherPayload := basePayload()
	otherPayload.Licensee = "另一家公司"
	otherToken := mustSign(t, otherPriv, otherPayload)
	swapped := strings.Split(otherToken, ".")[1]
	tampered = Magic + "." + swapped + "." + parts[2]
	if _, err := Verify(pub, tampered); err == nil {
		t.Error("替换载荷（换钥攻击）应验签失败")
	}
}

// TestValidateRejectsInvalidPayloads 逐一确认与验签端同语义的结构校验全部生效。
func TestValidateRejectsInvalidPayloads(t *testing.T) {
	priv, pub := newKeypair(t)
	cases := []struct {
		name    string
		mutate  func(*Payload)
		wantErr string
	}{
		{"版本号非 1", func(p *Payload) { p.V = 2 }, "不支持的凭证版本"},
		{"licenseId 为空", func(p *Payload) { p.LicenseID = "" }, "licenseId 不能为空"},
		{"licenseId 纯空白", func(p *Payload) { p.LicenseID = "   " }, "licenseId 不能为空"},
		{"版本名为空", func(p *Payload) { p.Edition = "" }, "edition 名称"},
		{"配额键为空", func(p *Payload) { p.Quotas = map[string]int{"": 5} }, "配额键 名称"},
		{"功能键为空", func(p *Payload) { p.Features = []string{""} }, "功能键 名称"},
		{"配额为 0", func(p *Payload) { p.Quotas = map[string]int{"screen": 0} }, "取值非法"},
		{"配额为 -2", func(p *Payload) { p.Quotas = map[string]int{"screen": -2} }, "取值非法"},
		{"功能键重复", func(p *Payload) { p.Features = []string{"custom_feature", "custom_feature"} }, "功能键 \"custom_feature\" 重复"},
		{"到期早于签发", func(p *Payload) {
			past := p.IssuedAt.Add(-24 * time.Hour)
			p.ExpiresAt = &past
		}, "expiresAt 早于 issuedAt"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p := basePayload()
			tc.mutate(p)
			token := mustSign(t, priv, p) // Sign 不做业务校验，才能构造出"带合法签名的废证"
			_, err := Verify(pub, token)
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("期望错误含 %q，实际: %v", tc.wantErr, err)
			}
			if !errors.Is(err, ErrInvalidLicense) {
				t.Fatalf("错误链应包含 ErrInvalidLicense: %v", err)
			}
		})
	}
}

// TestValidateForIssue 覆盖签发侧独有闸门：专业版配额下限、时间窗、指纹格式。
func TestValidateForIssue(t *testing.T) {
	now := time.Date(2026, 9, 4, 12, 0, 0, 0, time.UTC)
	fingerprint := strings.Repeat("ab", 16) // 32 位 hex

	cases := []struct {
		name    string
		mutate  func(*Payload)
		wantErr string // 空 = 期望通过
	}{
		{"专业版配额下调仍需注册表校验", func(p *Payload) { p.Quotas = map[string]int{"screen": 10} }, ""},
		{"专业版配额持平放行", func(p *Payload) { p.Quotas = map[string]int{"screen": 50} }, ""},
		{"专业版配额上调放行", func(p *Payload) { p.Quotas = map[string]int{"screen": 200} }, ""},
		{"专业版配额无限放行", func(p *Payload) { p.Quotas = map[string]int{"screen": -1} }, ""},
		{"企业版不受下限限制", func(p *Payload) { p.Edition = EditionEnterprise; p.Quotas = map[string]int{"screen": 1} }, ""},
		{"免费版不受下限限制", func(p *Payload) { p.Edition = EditionFree; p.Quotas = map[string]int{"screen": 1} }, ""},
		{"到期等于当前时间被拒", func(p *Payload) {
			t := now
			p.ExpiresAt = &t
		}, "早于或等于当前时间"},
		{"到期早于当前时间被拒", func(p *Payload) {
			t := now.Add(-time.Hour)
			p.ExpiresAt = &t
		}, "早于或等于当前时间"},
		{"到期等于签发时间被拒", func(p *Payload) {
			t := p.IssuedAt
			p.ExpiresAt = &t
		}, "必须晚于 issuedAt"},
		{"零值到期时间被拒", func(p *Payload) {
			t := time.Time{}
			p.ExpiresAt = &t
		}, "零值"},
		{"指纹格式非法被拒", func(p *Payload) { p.Fingerprints = []string{"abc123"} }, "32 位十六进制"},
		{"合法指纹放行", func(p *Payload) { p.Fingerprints = []string{fingerprint, strings.ToUpper(fingerprint)} }, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p := basePayload()
			tc.mutate(p)
			err := ValidateForIssue(p, now)
			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("期望通过，实际被拒: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("期望错误含 %q，实际: %v", tc.wantErr, err)
			}
			if !errors.Is(err, ErrIssueRejected) {
				t.Fatalf("错误链应包含 ErrIssueRejected: %v", err)
			}
		})
	}
}

// TestParseRejectsMalformed 非法文本必须在拆封阶段就被拒绝且不 panic。
func TestParseRejectsMalformed(t *testing.T) {
	priv, _ := newKeypair(t)
	good := mustSign(t, priv, basePayload())
	goodPayload := strings.Split(good, ".")[1]
	goodSig := strings.Split(good, ".")[2]

	cases := []struct {
		name    string
		text    string
		wantErr string
	}{
		{"随机文本", "hello world", "格式须为"},
		{"魔数不符", "OTHER-LICENSE.a.b", "格式须为"},
		{"段数不足", "KAMA-LICENSE-V1.aaa", "格式须为"},
		{"载荷非法 base64url", "KAMA-LICENSE-V1.@@@.###", "载荷不是合法 base64url"},
		{"载荷非法 JSON", Magic + "." + base64.RawURLEncoding.EncodeToString([]byte("not-json")) + "." + goodSig, "载荷 JSON 解析失败"},
		{"签名非法 base64url", Magic + "." + goodPayload + ".@@@", "签名不是合法 base64url"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, _, err := Parse(tc.text)
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("期望错误含 %q，实际: %v", tc.wantErr, err)
			}
		})
	}
}

// TestJSONFieldOrder 锁定 payload 的字段顺序与 omitempty 行为：
// 验签虽以原始字节为对象、与顺序无关，但签发端保持稳定布局便于人工比对与联调排查。
func TestJSONFieldOrder(t *testing.T) {
	p := basePayload()
	p.Notes = "备注"
	b, err := json.Marshal(p)
	if err != nil {
		t.Fatalf("序列化失败: %v", err)
	}
	want := `{"v":1,"system":"bi","licenseId":"BI-7K2M-4XQ9-2026-0001","edition":"professional","licensee":"杭州云启科技有限公司",` +
		`"quotas":{"screen":100},"features":["script_engine","http_datasource"],` +
		`"issuedAt":"2026-09-01T00:00:00Z","expiresAt":"2027-09-01T00:00:00Z","notes":"备注"}`
	if string(b) != want {
		t.Errorf("JSON 字段顺序/内容漂移:\n got=%s\nwant=%s", b, want)
	}

	// expiresAt 为 nil 时必须显式输出 null（永久授权语义由验签端按 null 识别）。
	p2 := basePayload()
	p2.ExpiresAt = nil
	b2, _ := json.Marshal(p2)
	if !strings.Contains(string(b2), `"expiresAt":null`) {
		t.Errorf("expiresAt 为 nil 应输出 null: %s", b2)
	}

	// system 省略时不得输出空键：omitempty 是"通用授权"能被识别的前提。
	p3 := basePayload()
	p3.System = ""
	b3, _ := json.Marshal(p3)
	if strings.Contains(string(b3), `"system"`) {
		t.Errorf("system 为空时应整体省略: %s", b3)
	}
}

// TestKernelHasNoProductWhitelist 钉住"内核不内置任何产品白名单"这一通用化前提：
// 任意产品的配额键/功能键/自定义版本都必须能通过结构校验，白名单只在注册文件里。
func TestKernelHasNoProductWhitelist(t *testing.T) {
	p := basePayload()
	p.System = "crm"
	p.Edition = "starter" // 产品自定义版本键
	p.Quotas = map[string]int{"customer": 500, "pipeline_stage": -1}
	p.Features = []string{"workflow", "sso_login"}
	if err := Validate(p); err != nil {
		t.Fatalf("内核不应按产品白名单拒绝合法标识: %v", err)
	}
	priv, pub := newKeypair(t)
	if _, err := Verify(pub, mustSign(t, priv, p)); err != nil {
		t.Fatalf("任意产品的合法载荷应能验签: %v", err)
	}
}

// TestNormalizeTimes 确认时间规整为 UTC 秒级，避免纳秒/时区噪音进入签发字节。
func TestNormalizeTimes(t *testing.T) {
	p := basePayload()
	p.IssuedAt = time.Date(2026, 9, 1, 8, 30, 15, 999999999, time.FixedZone("CST", 8*3600))
	NormalizeTimes(p)
	if got := p.IssuedAt.Format(time.RFC3339); got != "2026-09-01T00:30:15Z" {
		t.Errorf("issuedAt 规整结果异常: %s", got)
	}
	if p.ExpiresAt == nil || p.ExpiresAt.Location() != time.UTC {
		t.Errorf("expiresAt 应规整为 UTC")
	}
}
