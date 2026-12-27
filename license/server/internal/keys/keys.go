// Package keys 负责 Ed25519 签发密钥对的生成、落盘与加载。
//
// 落盘格式为 base64 标准编码的单行文本：私钥 ed25519.key（64 字节原始密钥）、
// 公钥 ed25519.pub（32 字节原始密钥）。私钥文件以 0600 权限写入，
// SaveKeyPair 默认拒绝覆盖已存在的密钥，防止误删在用签发私钥。
package keys

import (
	"crypto/ed25519"
	"encoding/base64"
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
// 除非 force 为 true，任一目标文件已存在即整体拒绝——换钥必须是显式决定。
// 写入前校验 pub 确实派生自 priv，杜绝调用方传错密钥对。
func SaveKeyPair(dir string, priv ed25519.PrivateKey, pub ed25519.PublicKey, force bool) error {
	if len(priv) != ed25519.PrivateKeySize {
		return fmt.Errorf("keys: 私钥长度 %d 字节，应为 %d", len(priv), ed25519.PrivateKeySize)
	}
	if len(pub) != ed25519.PublicKeySize || !priv.Public().(ed25519.PublicKey).Equal(pub) {
		return fmt.Errorf("keys: 公钥与私钥不配对，拒绝落盘")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("keys: 创建密钥目录失败: %w", err)
	}
	privPath := filepath.Join(dir, PrivateFileName)
	pubPath := filepath.Join(dir, PublicFileName)
	if !force {
		for _, p := range []string{privPath, pubPath} {
			if _, err := os.Stat(p); err == nil {
				return fmt.Errorf("keys: %s 已存在，覆盖须显式指定 --force（旧授权将全部失效）", p)
			}
		}
	}
	if err := os.WriteFile(privPath, base64Line(base64.StdEncoding, priv), 0o600); err != nil {
		return fmt.Errorf("keys: 私钥落盘失败: %w", err)
	}
	if err := os.WriteFile(pubPath, base64Line(base64.StdEncoding, pub), 0o644); err != nil {
		os.Remove(privPath)
		return fmt.Errorf("keys: 公钥落盘失败: %w", err)
	}
	return nil
}

// LoadPrivate 从 base64 文本文件加载私钥并校验长度。
func LoadPrivate(path string) (ed25519.PrivateKey, error) {
	raw, err := loadFile(path)
	if err != nil {
		return nil, err
	}
	if len(raw) != ed25519.PrivateKeySize {
		return nil, fmt.Errorf("keys: %s 私钥长度 %d 字节，应为 %d", path, len(raw), ed25519.PrivateKeySize)
	}
	return ed25519.PrivateKey(raw), nil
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
