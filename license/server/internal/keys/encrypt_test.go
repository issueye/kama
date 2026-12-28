package keys

import (
	"crypto/ed25519"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEncryptedPrivateRoundTrip(t *testing.T) {
	dir := t.TempDir()
	priv, pub, _ := Generate()
	privPath := filepath.Join(dir, PrivateFileName)
	pubPath := filepath.Join(dir, PublicFileName)
	if err := SaveKeyPairToWithPassphrase(privPath, pubPath, priv, pub, false, "correct horse"); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(privPath)
	if !strings.HasPrefix(strings.TrimSpace(string(raw)), EncryptedHeader) {
		t.Fatalf("私钥文件应为加密格式: %.40s", raw)
	}
	if st, _ := os.Stat(privPath); st.Mode().Perm() != 0o600 {
		t.Fatalf("加密私钥权限 = %o，应 600", st.Mode().Perm())
	}
	if !IsEncryptedPrivate(privPath) {
		t.Fatal("IsEncryptedPrivate 应为 true")
	}
	// 对口令可加载且可签验。
	got, encrypted, err := LoadPrivateWithPassphrase(privPath, "correct horse")
	if err != nil || !encrypted || !got.Equal(priv) {
		t.Fatalf("对口令加载失败: %v", err)
	}
	if !ed25519.Verify(pub, []byte("kama"), ed25519.Sign(got, []byte("kama"))) {
		t.Fatal("解密私钥签验失败")
	}
	// 错口令/无口令拒绝（签发失败口径）。
	if _, _, err := LoadPrivateWithPassphrase(privPath, "wrong"); err == nil {
		t.Fatal("错口令应拒绝加载")
	}
	if _, _, err := LoadPrivateWithPassphrase(privPath, ""); err == nil {
		t.Fatal("无口令应拒绝加载加密私钥")
	}
	// 篡改密文拒绝。
	tampered := strings.TrimSpace(string(raw))
	tampered = tampered[:len(tampered)-4] + "AAAA"
	os.WriteFile(privPath, []byte(tampered+"\n"), 0o600)
	if _, _, err := LoadPrivateWithPassphrase(privPath, "correct horse"); err == nil {
		t.Fatal("篡改密文应拒绝")
	}
}

func TestPlainCompatAndEncryptInPlace(t *testing.T) {
	dir := t.TempDir()
	priv, pub, _ := Generate()
	if err := SaveKeyPair(dir, priv, pub, false); err != nil {
		t.Fatal(err)
	}
	privPath := filepath.Join(dir, PrivateFileName)
	// 明文存量兼容：有无口令均可加载，encrypted=false 供上层告警。
	got, encrypted, err := LoadPrivateWithPassphrase(privPath, "")
	if err != nil || encrypted || !got.Equal(priv) {
		t.Fatalf("明文兼容加载失败: %v encrypted=%v", err, encrypted)
	}
	// 原地加密迁移后旧明文不再可读，须口令。
	if err := EncryptPrivateInPlace(privPath, ""); err == nil {
		t.Fatal("无口令加密应拒绝")
	}
	if err := EncryptPrivateInPlace(privPath, "s3cret"); err != nil {
		t.Fatal(err)
	}
	if !IsEncryptedPrivate(privPath) {
		t.Fatal("迁移后应为加密格式")
	}
	if _, _, err := LoadPrivateWithPassphrase(privPath, ""); err == nil {
		t.Fatal("迁移后无口令应拒绝")
	}
	got, _, err = LoadPrivateWithPassphrase(privPath, "s3cret")
	if err != nil || !got.Equal(priv) {
		t.Fatalf("迁移后对口令加载失败: %v", err)
	}
	// 已加密重复迁移幂等（口令正确时）。
	if err := EncryptPrivateInPlace(privPath, "s3cret"); err != nil {
		t.Fatalf("重复加密应幂等: %v", err)
	}
	if err := EncryptPrivateInPlace(privPath, "wrong"); err == nil {
		t.Fatal("已加密且口令错误应拒绝")
	}
	// 无明文备份残留。
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".bak") {
			t.Fatalf("不应留明文备份: %s", e.Name())
		}
	}
}
