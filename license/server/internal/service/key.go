package service

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"os"

	"kama/backend/pkg/errcode"
	"license/internal/bizcode"
	"license/internal/config"
	"license/internal/keys"
)

// KeyService 负责签发密钥的状态查看与更换（等价 CLI `license keygen --force`）。
// 密钥文件与 CLI sign/verify 共用同一份，Web 签发与 CLI 签发完全同源。
type KeyService struct {
	cfg   config.Keys
	audit AuditLogger
}

func NewKeyService(cfg config.Keys, audit AuditLogger) *KeyService {
	return &KeyService{cfg: cfg, audit: audit}
}

// KeyStatusView 是密钥状态视图（密钥管理页与工作台共用）。
type KeyStatusView struct {
	Algorithm   string `json:"algorithm"`
	KeyPath     string `json:"keyPath"`
	PubPath     string `json:"pubPath"`
	KeyExists   bool   `json:"keyExists"`
	PubExists   bool   `json:"pubExists"`
	PublicKey   string `json:"publicKey"`
	Fingerprint string `json:"fingerprint"`
	// Kid 当前签发公钥标识（与 Fingerprint 同口径，V2 载荷 kid）。
	Kid string `json:"kid,omitempty"`
	// ArchivedPublicKeys 轮换归档的旧公钥清单（供分发到验签端附加公钥，轮换不中断旧授权）。
	ArchivedPublicKeys []ArchivedPublicKeyView `json:"archivedPublicKeys,omitempty"`
}

// ArchivedPublicKeyView 是一把归档旧公钥的对外视图（只含公钥，可安全分发）。
type ArchivedPublicKeyView struct {
	Kid         string `json:"kid"`
	PublicKey   string `json:"publicKey"`
	Fingerprint string `json:"fingerprint"`
}

// Status 输出密钥对状态：路径、存在性、公钥体与指纹（供与 BI 大屏系统 内嵌公钥核对）。
func (s *KeyService) Status() *KeyStatusView {
	st := &KeyStatusView{
		Algorithm: "Ed25519",
		KeyPath:   s.cfg.PrivatePath,
		PubPath:   s.cfg.PublicPath,
	}
	if _, err := os.Stat(s.cfg.PrivatePath); err == nil {
		st.KeyExists = true
	}
	if pub, err := keys.LoadPublic(s.cfg.PublicPath); err == nil {
		st.PubExists = true
		st.PublicKey = base64.StdEncoding.EncodeToString(pub)
		st.Fingerprint = ShortFingerprint(pub)
		st.Kid = st.Fingerprint
	}
	for _, archived := range keys.ListArchivedPublicKeys(s.cfg.PublicPath) {
		st.ArchivedPublicKeys = append(st.ArchivedPublicKeys, ArchivedPublicKeyView{
			Kid: archived.Kid, PublicKey: base64.StdEncoding.EncodeToString(archived.PublicKey),
			Fingerprint: ShortFingerprint(archived.PublicKey),
		})
	}
	return st
}

// Rotate 更换密钥对。高危操作：必须显式携带确认词 REPLACE（等价 `license keygen --force`）。
// 轮换前先把旧公钥归档（archive/<kid>.pub）供分发到验签端附加公钥清单，
// 旧钥授权在重叠期继续可验（P3-2）；归档失败则中止轮换，绝不静默丢弃旧钥。
func (s *KeyService) Rotate(ctx context.Context, confirm, operator, ip string) (*KeyStatusView, error) {
	if confirm != "REPLACE" {
		return nil, errcode.New(bizcode.B0513,
			errcode.WithMsg("换钥会使旧授权全部失效；请求体须携带 {\"confirm\":\"REPLACE\"} 显式确认"))
	}
	oldKid, err := keys.ArchivePublicKey(s.cfg.PublicPath)
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("归档旧公钥失败，已中止轮换"), errcode.WithCause(err))
	}
	priv, pub, err := keys.Generate()
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("生成密钥对失败"), errcode.WithCause(err))
	}
	// 写回配置路径（含 LICENSE_KEY/LICENSE_PUB 自定义路径），不能按约定文件名落盘。
	if err := keys.SaveKeyPairTo(s.cfg.PrivatePath, s.cfg.PublicPath, priv, pub, true); err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("密钥落盘失败"), errcode.WithCause(err))
	}
	detail := "更换 Ed25519 密钥对（新公钥指纹 " + ShortFingerprint(pub) + "）"
	if oldKid != "" {
		detail += "，旧公钥已归档 kid=" + oldKid + " 供验签端附加分发"
	}
	auditLog(ctx, s.audit, operator, ActKeyRotate, detail, ip)
	return s.Status(), nil
}

// LoadPrivate 供签发链路加载私钥。
func (s *KeyService) LoadPrivate() (ed25519.PrivateKey, error) {
	return keys.LoadPrivate(s.cfg.PrivatePath)
}

// LoadPublic 供复核验签加载当前公钥。
func (s *KeyService) LoadPublic() (ed25519.PublicKey, error) {
	return keys.LoadPublic(s.cfg.PublicPath)
}

// ShortFingerprint 与 CLI `sign --verbose` 同口径：公钥 SHA-256 前 8 字节的 hex。
func ShortFingerprint(pub ed25519.PublicKey) string {
	sum := sha256.Sum256(pub)
	return hex.EncodeToString(sum[:8])
}

// LoadPublicKeys 供复核验签加载当前 + 归档旧公钥（轮换重叠期多钥验签）。
func (s *KeyService) LoadPublicKeys() ([]ed25519.PublicKey, error) {
	return keys.LoadPublicKeys(s.cfg.PublicPath)
}
