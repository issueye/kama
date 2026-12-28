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
