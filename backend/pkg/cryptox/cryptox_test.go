package cryptox

import (
	"strings"
	"testing"
)

const testHexKey = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

func TestRoundTrip(t *testing.T) {
	a, err := NewAead(testHexKey)
	if err != nil {
		t.Fatalf("NewAead: %v", err)
	}

	ct, err := a.Encrypt("s3cret-口令")
	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}
	if ct == "" || strings.Contains(ct, "s3cret") {
		t.Fatalf("密文异常: %q", ct)
	}
	pt, err := a.Decrypt(ct)
	if err != nil {
		t.Fatalf("Decrypt: %v", err)
	}
	if pt != "s3cret-口令" {
		t.Errorf("解密结果 = %q", pt)
	}
}

func TestEmptyPlaintext(t *testing.T) {
	a, _ := NewAead(testHexKey)
	ct, err := a.Encrypt("")
	if err != nil || ct != "" {
		t.Fatalf("空明文应直返空串，实际 %q, %v", ct, err)
	}
	pt, err := a.Decrypt("")
	if err != nil || pt != "" {
		t.Fatalf("空密文应直返空串，实际 %q, %v", pt, err)
	}
}

func TestWrongKeyAndTamper(t *testing.T) {
	a, _ := NewAead(testHexKey)
	other, _ := NewAead(strings.Repeat("ab", 32))

	ct, _ := a.Encrypt("data")
	if _, err := other.Decrypt(ct); err == nil {
		t.Fatal("换钥解密应失败")
	}

	tampered := ct[:len(ct)-2] + "=="
	if _, err := a.Decrypt(tampered); err == nil {
		t.Fatal("被篡改的密文应解密失败")
	}
}

func TestKeyValidation(t *testing.T) {
	if _, err := NewAead("不是hex"); err == nil {
		t.Error("非 hex 密钥应报错")
	}
	if _, err := NewAead("aabb"); err == nil {
		t.Error("长度不足的密钥应报错")
	}
}
