// Package cryptox 用 AES-256-GCM 加解密敏感配置（如数据源口令）。
package cryptox

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"strings"
)

const KeyBytes = 32

// Aead 是可直接复用的 AES-256-GCM 实例，多协程安全。
type Aead struct {
	gcm cipher.AEAD
}

// NewAead 接收 hex 编码的 32 字节密钥（配置项 security.datasourceKey）。
func NewAead(hexKey string) (*Aead, error) {
	key, err := hex.DecodeString(strings.TrimSpace(hexKey))
	if err != nil {
		return nil, fmt.Errorf("cryptox: 密钥必须是 hex 编码: %w", err)
	}
	if len(key) != KeyBytes {
		return nil, fmt.Errorf("cryptox: 密钥解码后必须为 %d 字节（hex %d 位），当前 %d 字节",
			KeyBytes, KeyBytes*2, len(key))
	}

	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("cryptox: 初始化 AES 失败: %w", err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("cryptox: 初始化 GCM 失败: %w", err)
	}
	return &Aead{gcm: gcm}, nil
}

// Encrypt 输出 base64(nonce|ciphertext)；空串直返空串，便于"未修改口令"语义。
func (a *Aead) Encrypt(plain string) (string, error) {
	if a == nil || a.gcm == nil {
		return "", errors.New("cryptox: 未初始化的 Aead")
	}
	if plain == "" {
		return "", nil
	}

	nonce := make([]byte, a.gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", fmt.Errorf("cryptox: 生成 nonce 失败: %w", err)
	}
	sealed := a.gcm.Seal(nonce, nonce, []byte(plain), nil)
	return base64.StdEncoding.EncodeToString(sealed), nil
}

// Decrypt 解析 base64(nonce|ciphertext)；密文被篡改或密钥不匹配时返回错误。
func (a *Aead) Decrypt(cipherB64 string) (string, error) {
	if a == nil || a.gcm == nil {
		return "", errors.New("cryptox: 未初始化的 Aead")
	}
	if cipherB64 == "" {
		return "", nil
	}

	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(cipherB64))
	if err != nil {
		return "", fmt.Errorf("cryptox: 密文不是合法 base64: %w", err)
	}
	ns := a.gcm.NonceSize()
	if len(raw) < ns {
		return "", errors.New("cryptox: 密文长度不足，缺少 nonce")
	}
	plain, err := a.gcm.Open(nil, raw[:ns], raw[ns:], nil)
	if err != nil {
		return "", fmt.Errorf("cryptox: 解密失败（密钥不匹配或密文被篡改）: %w", err)
	}
	return string(plain), nil
}
