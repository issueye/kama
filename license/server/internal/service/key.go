package service

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"os"
	"sync"
	"time"

	"kama/backend/pkg/logx"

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
	// 解密后私钥缓存（按文件 mtime/size 失效）：PBKDF2 60 万次迭代不重复付费；
	// 口令只经环境变量注入，缓存只存私钥字节于进程内存，轮换/加密后失效。
	mu          sync.Mutex
	cachedPriv  ed25519.PrivateKey
	cachedMtime time.Time
	cachedSize  int64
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
	// 私钥保管状态（决策 D7=A）：加密形态、口令是否已注入（不回口令本身）、
	// 公私钥配对检查结果与告警文案。
	PrivateKeyEncrypted  bool   `json:"privateKeyEncrypted"`
	PassphraseConfigured bool   `json:"passphraseConfigured"`
	Paired               bool   `json:"paired"`
	PairWarning          string `json:"pairWarning,omitempty"`
	EncryptionWarning    string `json:"encryptionWarning,omitempty"`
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
	// 私钥保管与配对状态检查（不打印私钥/口令）。
	st.PassphraseConfigured = keys.PassphraseFromEnv() != ""
	if st.KeyExists {
		st.PrivateKeyEncrypted = keys.IsEncryptedPrivate(s.cfg.PrivatePath)
		switch {
		case st.PrivateKeyEncrypted && !st.PassphraseConfigured:
			st.EncryptionWarning = "私钥已口令加密但未注入 LICENSE_KEY_PASSPHRASE，签发将被拒绝"
		case !st.PrivateKeyEncrypted && st.PassphraseConfigured:
			st.EncryptionWarning = "私钥仍为明文存放，已注入的口令未生效；请执行加密迁移或轮换"
		case !st.PrivateKeyEncrypted:
			st.EncryptionWarning = "私钥明文存放；建议设置 LICENSE_KEY_PASSPHRASE 后执行加密迁移（决策 D7）"
		}
		if st.PubExists {
			if priv, err := s.LoadPrivate(); err != nil {
				st.PairWarning = "私钥无法加载（口令错误或文件损坏），签发将被拒绝"
			} else if pub, err := keys.LoadPublic(s.cfg.PublicPath); err == nil &&
				priv.Public().(ed25519.PublicKey).Equal(pub) {
				st.Paired = true
			} else {
				st.PairWarning = "公私钥不配对：签发授权将无法被当前公钥验签，请核查密钥文件"
			}
		}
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
	// 口令已注入时新私钥口令加密落盘（D7）；未注入兼容明文并在状态页告警。
	passphrase := keys.PassphraseFromEnv()
	if err := keys.SaveKeyPairToWithPassphrase(s.cfg.PrivatePath, s.cfg.PublicPath, priv, pub, true, passphrase); err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("密钥落盘失败"), errcode.WithCause(err))
	}
	s.invalidateCache()
	detail := "更换 Ed25519 密钥对（新公钥指纹 " + ShortFingerprint(pub) + "）"
	if passphrase != "" {
		detail += "，新私钥已口令加密存放"
	} else {
		detail += "，新私钥明文存放（未注入 LICENSE_KEY_PASSPHRASE）"
		logx.L().Warn("密钥轮换后私钥为明文存放，建议设置 LICENSE_KEY_PASSPHRASE 后加密迁移")
	}
	if oldKid != "" {
		detail += "，旧公钥已归档 kid=" + oldKid + " 供验签端附加分发"
	}
	auditLog(ctx, s.audit, operator, ActKeyRotate, detail, ip)
	return s.Status(), nil
}

// LoadPrivate 供签发链路加载私钥（加密文件经环境口令解密，错口令报错拒签；
// 明文存量兼容并在状态页告警）。结果按文件 mtime/size 缓存。
func (s *KeyService) LoadPrivate() (ed25519.PrivateKey, error) {
	info, statErr := os.Stat(s.cfg.PrivatePath)
	s.mu.Lock()
	if statErr == nil && s.cachedPriv != nil &&
		info.ModTime().Equal(s.cachedMtime) && info.Size() == s.cachedSize {
		priv := s.cachedPriv
		s.mu.Unlock()
		return priv, nil
	}
	s.mu.Unlock()
	priv, encrypted, err := keys.LoadPrivateWithPassphrase(s.cfg.PrivatePath, keys.PassphraseFromEnv())
	if err != nil {
		return nil, err
	}
	if !encrypted {
		logx.L().Warn("签发私钥为明文存放，建议设置 LICENSE_KEY_PASSPHRASE 后执行加密迁移（决策 D7）")
	}
	if statErr == nil {
		s.mu.Lock()
		s.cachedPriv, s.cachedMtime, s.cachedSize = priv, info.ModTime(), info.Size()
		s.mu.Unlock()
	}
	return priv, nil
}

func (s *KeyService) invalidateCache() {
	s.mu.Lock()
	s.cachedPriv = nil
	s.mu.Unlock()
}

// EncryptPrivate 把现有明文私钥原地口令加密（须先注入 LICENSE_KEY_PASSPHRASE，
// 请求体携带 {"confirm":"ENCRYPT"} 显式确认；落审计，不记口令）。
func (s *KeyService) EncryptPrivate(ctx context.Context, confirm, operator, ip string) (*KeyStatusView, error) {
	if confirm != "ENCRYPT" {
		return nil, errcode.New(bizcode.B0513,
			errcode.WithMsg("加密私钥须请求体携带 {\"confirm\":\"ENCRYPT\"} 显式确认"))
	}
	passphrase := keys.PassphraseFromEnv()
	if passphrase == "" {
		return nil, errcode.New(bizcode.B0500,
			errcode.WithMsg("未注入环境变量 LICENSE_KEY_PASSPHRASE，无法加密私钥；请先注入并重启服务"))
	}
	if err := keys.EncryptPrivateInPlace(s.cfg.PrivatePath, passphrase); err != nil {
		return nil, errcode.New(bizcode.B0500, errcode.WithMsg("加密私钥失败"), errcode.WithCause(err))
	}
	s.invalidateCache()
	auditLog(ctx, s.audit, operator, ActKeyEncrypt, "私钥已口令加密存放（PBKDF2+AES-GCM）", ip)
	return s.Status(), nil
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
