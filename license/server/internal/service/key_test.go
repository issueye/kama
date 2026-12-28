package service

import (
	"context"
	"crypto/ed25519"
	"path/filepath"
	"testing"

	"license/internal/config"
	"license/internal/keys"
)

type fakeAudit struct{ actions []string }

func (f *fakeAudit) Append(_ context.Context, _, action, _, _ string) error {
	f.actions = append(f.actions, action)
	return nil
}

// 自定义密钥路径（LICENSE_KEY/LICENSE_PUB）下轮换必须写回配置路径，
// 旧实现按约定文件名落盘导致轮换静默无效（P2-2 回归）。
func TestRotateWritesConfiguredPaths(t *testing.T) {
	dir := t.TempDir()
	cfg := config.Keys{
		PrivatePath: filepath.Join(dir, "custom", "signing.key"),
		PublicPath:  filepath.Join(dir, "custom", "signing.pub"),
	}
	priv, pub, _ := keys.Generate()
	if err := keys.SaveKeyPairTo(cfg.PrivatePath, cfg.PublicPath, priv, pub, false); err != nil {
		t.Fatal(err)
	}
	audit := &fakeAudit{}
	svc := NewKeyService(cfg, audit)
	if _, err := svc.Rotate(context.Background(), "WRONG", "admin", "127.0.0.1"); err == nil {
		t.Fatal("无确认词应拒绝轮换")
	}
	st, err := svc.Rotate(context.Background(), "REPLACE", "admin", "127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	if !st.KeyExists || !st.PubExists || st.Fingerprint == ShortFingerprint(pub) {
		t.Fatalf("轮换后状态异常: %+v", st)
	}
	newPub, err := svc.LoadPublic()
	if err != nil || ShortFingerprint(newPub) != st.Fingerprint {
		t.Fatalf("配置路径公钥未更新: %v", err)
	}
	newPriv, err := svc.LoadPrivate()
	if err != nil || !newPriv.Public().(ed25519.PublicKey).Equal(newPub) {
		t.Fatalf("轮换后公私钥不配对: %v", err)
	}
	if len(audit.actions) != 1 || audit.actions[0] != ActKeyRotate {
		t.Fatalf("轮换应落一条审计，实际 %v", audit.actions)
	}
}

// 口令加密（D7）：注入环境口令后轮换新私钥加密落盘、状态配对正常；
// 错口令加载私钥失败（签发拒绝）；明文存量状态告警。
func TestKeyServicePassphraseEncryption(t *testing.T) {
	dir := t.TempDir()
	cfg := config.Keys{
		PrivatePath: filepath.Join(dir, "signing.key"),
		PublicPath:  filepath.Join(dir, "signing.pub"),
	}
	svc := NewKeyService(cfg, &fakeAudit{})

	// 无口令轮换：明文 + 状态告警。
	t.Setenv(keys.PassphraseEnv, "")
	st, err := svc.Rotate(context.Background(), "REPLACE", "admin", "")
	if err != nil {
		t.Fatal(err)
	}
	if st.PrivateKeyEncrypted || st.EncryptionWarning == "" || !st.Paired {
		t.Fatalf("明文状态异常: %+v", st)
	}

	// 注入对口令并加密迁移：状态加密+配对，私钥可加载。
	t.Setenv(keys.PassphraseEnv, "open-sesame")
	if _, err := svc.EncryptPrivate(context.Background(), "WRONG", "admin", ""); err == nil {
		t.Fatal("无确认词加密应拒绝")
	}
	st, err = svc.EncryptPrivate(context.Background(), "ENCRYPT", "admin", "")
	if err != nil {
		t.Fatal(err)
	}
	if !st.PrivateKeyEncrypted || !st.PassphraseConfigured || !st.Paired || st.EncryptionWarning != "" {
		t.Fatalf("加密后状态异常: %+v", st)
	}
	if _, err := svc.LoadPrivate(); err != nil {
		t.Fatalf("对口令加载私钥失败: %v", err)
	}

	// 错口令：新服务实例（无缓存）加载失败，状态配对告警。
	t.Setenv(keys.PassphraseEnv, "wrong-pass")
	svc2 := NewKeyService(cfg, &fakeAudit{})
	if _, err := svc2.LoadPrivate(); err == nil {
		t.Fatal("错口令应拒绝加载私钥（拒签）")
	}
	if st := svc2.Status(); st.Paired || st.PairWarning == "" {
		t.Fatalf("错口令状态应配对告警: %+v", st)
	}

	// 对口令轮换：新私钥直接加密落盘，旧公钥归档。
	t.Setenv(keys.PassphraseEnv, "open-sesame")
	st, err = svc2.Rotate(context.Background(), "REPLACE", "admin", "")
	if err != nil {
		t.Fatal(err)
	}
	if !st.PrivateKeyEncrypted || !st.Paired || len(st.ArchivedPublicKeys) != 1 {
		t.Fatalf("加密轮换状态异常: %+v", st)
	}
}
