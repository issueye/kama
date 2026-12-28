// Package keys 负责 Ed25519 签发密钥对的生成、落盘与加载。
//
// 落盘格式为单行文本：私钥 ed25519.key（明文 base64 存量兼容，或口令加密
// KAMA-ENCRYPTED-KEY-V1，见 encrypt.go）、公钥 ed25519.pub（base64）。
// 私钥文件以 0600 权限写入，
// SaveKeyPair 默认拒绝覆盖已存在的密钥，防止误删在用签发私钥。
package keys

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// 密钥文件的默认文件名，CLI 与 Web 后台共用同一约定。
const (
	PrivateFileName = "ed25519.key"
	PublicFileName  = "ed25519.pub"
)

// Generate 生成一对全新的 Ed25519 密钥（注意：标准库返回顺序为 pub、priv，此处调转为 priv、pub）。
func Generate() (ed25519.PrivateKey, ed25519.PublicKey, error) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		return nil, nil, fmt.Errorf("keys: 生成 Ed25519 密钥对失败: %w", err)
	}
	return priv, pub, nil
}

// SaveKeyPair 把密钥对写入 dir 下的约定文件名。
func SaveKeyPair(dir string, priv ed25519.PrivateKey, pub ed25519.PublicKey, force bool) error {
	return SaveKeyPairTo(filepath.Join(dir, PrivateFileName), filepath.Join(dir, PublicFileName), priv, pub, force)
}

// SaveKeyPairTo 把密钥对写入指定路径（支持 LICENSE_KEY/LICENSE_PUB 自定义路径，
// 轮换必须写回配置路径而非约定文件名，否则换钥静默无效）。
// 除非 force 为 true，任一目标文件已存在即整体拒绝——换钥必须是显式决定。
// 写入前校验 pub 确实派生自 priv，杜绝调用方传错密钥对。
// 落盘原子性：先写同目录临时文件再 rename 安装；force 覆盖时旧文件先改名备份，
// 任一步失败回滚备份——绝不出现「私钥已删/已换、公钥还是旧的」的半成品状态，
// 更不能像旧实现那样在公钥写失败时删掉（可能是原在用）私钥。
func SaveKeyPairTo(privPath, pubPath string, priv ed25519.PrivateKey, pub ed25519.PublicKey, force bool) error {
	return saveKeyPairContent(privPath, pubPath, priv, pub, force, base64Line(base64.StdEncoding, priv))
}

// saveKeyPairContent 是 SaveKeyPairTo 的实现：privContent 为私钥文件完整内容
// （明文 base64 或口令加密单行），原子落盘与回滚口径一致。
func saveKeyPairContent(privPath, pubPath string, priv ed25519.PrivateKey, pub ed25519.PublicKey, force bool, privContent []byte) error {
	if len(priv) != ed25519.PrivateKeySize {
		return fmt.Errorf("keys: 私钥长度 %d 字节，应为 %d", len(priv), ed25519.PrivateKeySize)
	}
	if len(pub) != ed25519.PublicKeySize || !priv.Public().(ed25519.PublicKey).Equal(pub) {
		return fmt.Errorf("keys: 公钥与私钥不配对，拒绝落盘")
	}
	for _, p := range []string{privPath, pubPath} {
		if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
			return fmt.Errorf("keys: 创建密钥目录失败: %w", err)
		}
	}
	if !force {
		for _, p := range []string{privPath, pubPath} {
			if _, err := os.Stat(p); err == nil {
				return fmt.Errorf("keys: %s 已存在，覆盖须显式指定 --force（旧授权将全部失效）", p)
			}
		}
	}
	privTmp, err := writeTemp(privPath, privContent, 0o600)
	if err != nil {
		return fmt.Errorf("keys: 私钥落盘失败: %w", err)
	}
	defer os.Remove(privTmp)
	pubTmp, err := writeTemp(pubPath, base64Line(base64.StdEncoding, pub), 0o644)
	if err != nil {
		return fmt.Errorf("keys: 公钥落盘失败: %w", err)
	}
	defer os.Remove(pubTmp)
	// 备份旧文件（force 轮换），安装失败逐项回滚。
	type slot struct{ path, tmp, bak string }
	slots := []slot{{privPath, privTmp, ""}, {pubPath, pubTmp, ""}}
	rollback := func() {
		for _, sl := range slots {
			if sl.bak != "" {
				os.Remove(sl.path)
				os.Rename(sl.bak, sl.path)
			}
		}
	}
	for i := range slots {
		if _, err := os.Stat(slots[i].path); err == nil {
			bak := slots[i].path + ".bak"
			os.Remove(bak)
			if err := os.Rename(slots[i].path, bak); err != nil {
				rollback()
				return fmt.Errorf("keys: 备份旧密钥失败: %w", err)
			}
			slots[i].bak = bak
		}
	}
	for _, sl := range slots {
		if err := os.Rename(sl.tmp, sl.path); err != nil {
			rollback()
			return fmt.Errorf("keys: 密钥安装失败: %w", err)
		}
	}
	for _, sl := range slots {
		if sl.bak != "" {
			os.Remove(sl.bak)
		}
	}
	return nil
}

// writeTemp 在目标同目录写临时文件（保证 rename 同文件系统原子），权限位与目标一致。
func writeTemp(target string, data []byte, perm os.FileMode) (string, error) {
	f, err := os.CreateTemp(filepath.Dir(target), ".key-*")
	if err != nil {
		return "", err
	}
	name := f.Name()
	if _, err := f.Write(data); err != nil {
		f.Close()
		os.Remove(name)
		return "", err
	}
	if err := f.Chmod(perm); err != nil {
		f.Close()
		os.Remove(name)
		return "", err
	}
	if err := f.Close(); err != nil {
		os.Remove(name)
		return "", err
	}
	return name, nil
}

// LoadPrivate 加载私钥：明文 base64 存量兼容直读；口令加密文件经
// 环境变量 LICENSE_KEY_PASSPHRASE 解密（错口令/无口令报错，拒绝签发）。
func LoadPrivate(path string) (ed25519.PrivateKey, error) {
	priv, _, err := LoadPrivateWithPassphrase(path, PassphraseFromEnv())
	return priv, err
}

// LoadPublic 从 base64 文本文件加载公钥并校验长度。
func LoadPublic(path string) (ed25519.PublicKey, error) {
	raw, err := loadFile(path)
	if err != nil {
		return nil, err
	}
	if len(raw) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("keys: %s 公钥长度 %d 字节，应为 %d", path, len(raw), ed25519.PublicKeySize)
	}
	return ed25519.PublicKey(raw), nil
}

// loadFile 读取密钥文件并解码 base64 正文（容忍首尾空白与换行）。
func loadFile(path string) ([]byte, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("keys: 读取密钥文件失败: %w", err)
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(data)))
	if err != nil {
		return nil, fmt.Errorf("keys: %s 不是合法的 base64 密钥文件: %w", path, err)
	}
	return raw, nil
}

// base64Line 输出带结尾换行的单行 base64。
func base64Line(enc *base64.Encoding, raw []byte) []byte {
	return append([]byte(enc.EncodeToString(raw)), '\n')
}

// --- 公钥归档（P3-2 轮换重叠期）---
// 轮换前把旧公钥归档到 <公钥目录>/archive/<kid>.pub，供分发到验签端附加公钥清单，
// 旧钥授权（V1 与旧钥 V2）在重叠期继续可验。归档只含公钥，可安全分发。

// ArchivedPublicKey 是一把归档旧公钥（kid + 公钥体）。
type ArchivedPublicKey struct {
	Kid       string
	PublicKey ed25519.PublicKey
}

// ArchiveDir 返回公钥归档目录（公钥文件同目录下 archive/）。
func ArchiveDir(pubPath string) string {
	return filepath.Join(filepath.Dir(pubPath), "archive")
}

// ArchivePublicKey 把当前公钥文件归档为 archive/<kid>.pub（0644，原子落盘）。
// 公钥不存在返回 ("", nil)（首次生成无旧钥可归档）；归档已存在且内容一致视为成功。
func ArchivePublicKey(pubPath string) (string, error) {
	pub, err := LoadPublic(pubPath)
	if err != nil {
		if os.IsNotExist(err) || strings.Contains(err.Error(), "no such file") {
			return "", nil
		}
		// 文件存在但损坏：轮换前必须暴露，避免静默丢弃旧钥验签能力。
		if _, statErr := os.Stat(pubPath); statErr != nil {
			return "", nil
		}
		return "", err
	}
	kid := keyID(pub)
	dir := ArchiveDir(pubPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("keys: 创建公钥归档目录失败: %w", err)
	}
	target := filepath.Join(dir, kid+".pub")
	if existing, err := LoadPublic(target); err == nil && existing.Equal(pub) {
		return kid, nil
	}
	tmp, err := writeTemp(target, base64Line(base64.StdEncoding, pub), 0o644)
	if err != nil {
		return "", fmt.Errorf("keys: 归档旧公钥失败: %w", err)
	}
	defer os.Remove(tmp)
	if err := os.Rename(tmp, target); err != nil {
		return "", fmt.Errorf("keys: 归档旧公钥失败: %w", err)
	}
	return kid, nil
}

// ListArchivedPublicKeys 列出归档旧公钥（按 kid 排序，损坏文件跳过不阻断）。
func ListArchivedPublicKeys(pubPath string) []ArchivedPublicKey {
	entries, err := os.ReadDir(ArchiveDir(pubPath))
	if err != nil {
		return nil
	}
	var out []ArchivedPublicKey
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".pub") {
			continue
		}
		pub, err := LoadPublic(filepath.Join(ArchiveDir(pubPath), e.Name()))
		if err != nil {
			continue
		}
		out = append(out, ArchivedPublicKey{Kid: keyID(pub), PublicKey: pub})
	}
	for i := 0; i < len(out); i++ {
		for j := i + 1; j < len(out); j++ {
			if out[j].Kid < out[i].Kid {
				out[i], out[j] = out[j], out[i]
			}
		}
	}
	return out
}

// LoadPublicKeys 返回当前公钥 + 归档旧公钥（去重，当前在前），供复核验签多钥尝试。
func LoadPublicKeys(pubPath string) ([]ed25519.PublicKey, error) {
	current, err := LoadPublic(pubPath)
	if err != nil {
		return nil, err
	}
	out := []ed25519.PublicKey{current}
	for _, archived := range ListArchivedPublicKeys(pubPath) {
		dup := false
		for _, pub := range out {
			if pub.Equal(archived.PublicKey) {
				dup = true
				break
			}
		}
		if !dup {
			out = append(out, archived.PublicKey)
		}
	}
	return out, nil
}

// keyID 与内核 license.KeyID 同口径（SHA-256 前 8 字节 hex）；
// 本包不 import 内核以免 keys 层反向依赖业务格式，口径由测试钉死一致。
func keyID(pub ed25519.PublicKey) string {
	sum := sha256.Sum256(pub)
	return hex.EncodeToString(sum[:8])
}
