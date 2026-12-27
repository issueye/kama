// regen_golden_test.go 提供黄金样本的重生成入口（仅在显式要求时执行）。
//
// 用法：LICENSE_REGEN_GOLDEN=1 go test ./pkg/license -run TestRegenerateGoldenSample
//
// 样本用一次性 Ed25519 密钥签出，私钥即刻丢弃——黄金用例只钉"载荷字节布局"，
// 不依赖签名可被任何人验证；需要可验签的样本请走签发端正式签发。
package license

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// samplePayload 是 testdata 黄金样本的载荷；字段取值与 license/examples/customer.json 同源。
func samplePayload() *Payload {
	issued := time.Date(2026, 9, 4, 16, 52, 54, 0, time.UTC)
	expires := time.Date(2027, 9, 30, 23, 59, 59, 0, time.UTC)
	return &Payload{
		V:            FormatVersion,
		System:       "bi",
		LicenseID:    "BI-7K2M-4XQ9-2026-0001",
		Edition:      EditionProfessional,
		Licensee:     "杭州云启科技有限公司",
		Quotas:       map[string]int{"assetStorageMB": 10240, "screen": 100},
		Features:     []string{"script_engine", "http_datasource", "screen_export", "screen_import", "watermark_free"},
		IssuedAt:     issued,
		ExpiresAt:    &expires,
		Fingerprints: []string{},
		Notes:        "示例授权：演示与联调用；正式交付请填入客户回传的机器指纹",
	}
}

func TestRegenerateGoldenSample(t *testing.T) {
	if os.Getenv("LICENSE_REGEN_GOLDEN") != "1" {
		t.Skip("设置 LICENSE_REGEN_GOLDEN=1 以重生成黄金样本")
	}
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("生成一次性密钥失败: %v", err)
	}
	_ = pub

	p := samplePayload()
	NormalizeTimes(p)
	token, _, err := Sign(priv, p)
	if err != nil {
		t.Fatalf("签发样本失败: %v", err)
	}
	if err := os.WriteFile(filepath.Join("testdata", "customer.license"), []byte(token+"\n"), 0o644); err != nil {
		t.Fatalf("写入 customer.license 失败: %v", err)
	}

	// 人读示例：省略 v（签发时强制写入），其余字段与载荷一致。
	example := struct {
		System       string         `json:"system"`
		LicenseID    string         `json:"licenseId"`
		Edition      string         `json:"edition"`
		Licensee     string         `json:"licensee"`
		Quotas       map[string]int `json:"quotas"`
		Features     []string       `json:"features"`
		IssuedAt     string         `json:"issuedAt"`
		ExpiresAt    string         `json:"expiresAt"`
		Fingerprints []string       `json:"fingerprints"`
		Notes        string         `json:"notes"`
	}{
		System: p.System, LicenseID: p.LicenseID, Edition: p.Edition, Licensee: p.Licensee,
		Quotas: p.Quotas, Features: p.Features,
		IssuedAt: p.IssuedAt.Format(time.RFC3339), ExpiresAt: p.ExpiresAt.Format(time.RFC3339),
		Fingerprints: []string{}, Notes: p.Notes,
	}
	buf, err := json.MarshalIndent(example, "", "  ")
	if err != nil {
		t.Fatalf("序列化示例失败: %v", err)
	}
	if err := os.WriteFile(filepath.Join("testdata", "customer.json"), append(buf, '\n'), 0o644); err != nil {
		t.Fatalf("写入 customer.json 失败: %v", err)
	}
	t.Logf("黄金样本已重生成（一次性密钥已丢弃）")
}
