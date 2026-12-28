package keys

import (
	"crypto/ed25519"
	"os"
	"path/filepath"
	"testing"
)

func TestSaveLoadRoundTrip(t *testing.T) {
	dir := t.TempDir()
	priv, pub, err := Generate()
	if err != nil {
		t.Fatal(err)
	}
	if err := SaveKeyPair(dir, priv, pub, false); err != nil {
		t.Fatal(err)
	}
	gotPriv, err := LoadPrivate(filepath.Join(dir, PrivateFileName))
	if err != nil || !gotPriv.Equal(priv) {
		t.Fatalf("私钥往返不一致: %v", err)
	}
	gotPub, err := LoadPublic(filepath.Join(dir, PublicFileName))
	if err != nil || !gotPub.Equal(pub) {
		t.Fatalf("公钥往返不一致: %v", err)
	}
	if st, _ := os.Stat(filepath.Join(dir, PrivateFileName)); st.Mode().Perm() != 0o600 {
		t.Fatalf("私钥权限 = %o，应 600", st.Mode().Perm())
	}
	// 签验可用
	msg := []byte("kama")
	if !ed25519.Verify(gotPub, msg, ed25519.Sign(gotPriv, msg)) {
		t.Fatal("签验失败")
	}
}

func TestSaveRefusesOverwriteAndMismatchedPair(t *testing.T) {
	dir := t.TempDir()
	priv, pub, _ := Generate()
	if err := SaveKeyPair(dir, priv, pub, false); err != nil {
		t.Fatal(err)
	}
	priv2, pub2, _ := Generate()
	if err := SaveKeyPair(dir, priv2, pub2, false); err == nil {
		t.Fatal("无 force 覆盖应拒绝")
	}
	// 拒绝后旧钥完好
	if got, _ := LoadPrivate(filepath.Join(dir, PrivateFileName)); !got.Equal(priv) {
		t.Fatal("拒绝覆盖后旧私钥被动过")
	}
	if err := SaveKeyPair(t.TempDir(), priv, pub2, false); err == nil {
		t.Fatal("公私钥不配对应拒绝")
	}
	if err := SaveKeyPair(t.TempDir(), priv[:32], pub, false); err == nil {
		t.Fatal("私钥长度错误应拒绝")
	}
}

func TestForceRotateReplacesPairAtomically(t *testing.T) {
	dir := t.TempDir()
	priv, pub, _ := Generate()
	if err := SaveKeyPair(dir, priv, pub, false); err != nil {
		t.Fatal(err)
	}
	priv2, pub2, _ := Generate()
	if err := SaveKeyPair(dir, priv2, pub2, true); err != nil {
		t.Fatal(err)
	}
	gotPriv, _ := LoadPrivate(filepath.Join(dir, PrivateFileName))
	gotPub, _ := LoadPublic(filepath.Join(dir, PublicFileName))
	if !gotPriv.Equal(priv2) || !gotPub.Equal(pub2) {
		t.Fatal("轮换后不是新密钥对")
	}
	// 无临时/备份残留
	entries, _ := os.ReadDir(dir)
	if len(entries) != 2 {
		t.Fatalf("目录应只有两把钥匙，实际 %d 项", len(entries))
	}
}

func TestSaveKeyPairToCustomPaths(t *testing.T) {
	dir := t.TempDir()
	privPath := filepath.Join(dir, "sub", "signing.key")
	pubPath := filepath.Join(dir, "other", "signing.pub")
	priv, pub, _ := Generate()
	if err := SaveKeyPairTo(privPath, pubPath, priv, pub, false); err != nil {
		t.Fatal(err)
	}
	if got, err := LoadPrivate(privPath); err != nil || !got.Equal(priv) {
		t.Fatalf("自定义私钥路径往返失败: %v", err)
	}
	if got, err := LoadPublic(pubPath); err != nil || !got.Equal(pub) {
		t.Fatalf("自定义公钥路径往返失败: %v", err)
	}
	// 轮换写回同一自定义路径
	priv2, pub2, _ := Generate()
	if err := SaveKeyPairTo(privPath, pubPath, priv2, pub2, true); err != nil {
		t.Fatal(err)
	}
	if got, _ := LoadPublic(pubPath); !got.Equal(pub2) {
		t.Fatal("自定义路径轮换未生效")
	}
}

func TestLoadRejectsGarbage(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "bad.key")
	os.WriteFile(p, []byte("not-base64!!"), 0o600)
	if _, err := LoadPrivate(p); err == nil {
		t.Fatal("非法 base64 应拒绝")
	}
	os.WriteFile(p, []byte("aGk=\n"), 0o600) // "hi"，长度不对
	if _, err := LoadPrivate(p); err == nil {
		t.Fatal("长度错误应拒绝")
	}
	if _, err := LoadPublic(filepath.Join(dir, "missing.pub")); err == nil {
		t.Fatal("文件不存在应报错")
	}
}

// 轮换归档：旧公钥归档后可列出/多钥加载，kid 口径与内核一致（SHA-256 前 8 字节 hex）。
func TestArchivePublicKey(t *testing.T) {
	dir := t.TempDir()
	priv, pub, _ := Generate()
	if err := SaveKeyPair(dir, priv, pub, false); err != nil {
		t.Fatal(err)
	}
	pubPath := filepath.Join(dir, PublicFileName)
	kid, err := ArchivePublicKey(pubPath)
	if err != nil || kid == "" {
		t.Fatalf("归档失败: kid=%q err=%v", kid, err)
	}
	// 幂等：重复归档同一把钥成功且清单不重复。
	if kid2, err := ArchivePublicKey(pubPath); err != nil || kid2 != kid {
		t.Fatalf("重复归档应幂等: %q %v", kid2, err)
	}
	archived := ListArchivedPublicKeys(pubPath)
	if len(archived) != 1 || archived[0].Kid != kid || !archived[0].PublicKey.Equal(pub) {
		t.Fatalf("归档清单异常: %+v", archived)
	}
	// 轮换到新钥后 LoadPublicKeys = [新, 旧]。
	priv2, pub2, _ := Generate()
	if err := SaveKeyPair(dir, priv2, pub2, true); err != nil {
		t.Fatal(err)
	}
	pubs, err := LoadPublicKeys(pubPath)
	if err != nil || len(pubs) != 2 || !pubs[0].Equal(pub2) || !pubs[1].Equal(pub) {
		t.Fatalf("多钥加载异常: %v %v", pubs, err)
	}
	// 无公钥文件时归档为无操作（首次生成）。
	if kid, err := ArchivePublicKey(filepath.Join(t.TempDir(), "ed25519.pub")); err != nil || kid != "" {
		t.Fatalf("无旧钥归档应无操作: %q %v", kid, err)
	}
}
