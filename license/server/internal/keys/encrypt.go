package keys

// encrypt.go 实现私钥口令加密存放（决策 D7=A 起步）：
//   - 格式：单行 "KAMA-ENCRYPTED-KEY-V1." + base64(salt16 | nonce12 | AES-256-GCM 密文)；
//   - KDF：PBKDF2-HMAC-SHA256（标准库自实现，不新增依赖），600000 次迭代；
//   - 口令只经环境变量 LICENSE_KEY_PASSPHRASE 注入，绝不落库、不打印、不写日志；
//   - 明文存量兼容：无口令/明文文件照常加载，由上层状态检查告警并引导迁移。

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// EncryptedHeader 是口令加密私钥文件的单行前缀。
const EncryptedHeader = "KAMA-ENCRYPTED-KEY-V1."

// PassphraseEnv 是口令注入环境变量名。
const PassphraseEnv = "LICENSE_KEY_PASSPHRASE"

const (
	pbkdf2Iterations = 600_000
	saltSize         = 16
	nonceSize        = 12 // AES-GCM 标准 nonce
)

// PassphraseFromEnv 读取口令环境变量（不缓存、不打印）。
func PassphraseFromEnv() string {
	return os.Getenv(PassphraseEnv)
}

// pbkdf2SHA256 是 PBKDF2-HMAC-SHA256 的标准库实现（RFC 8018）。
func pbkdf2SHA256(password, salt []byte, iterations, keyLen int) []byte {
	hashLen := sha256.Size
	blocks := (keyLen + hashLen - 1) / hashLen
	var derived []byte
	for block := 1; block <= blocks; block++ {
		mac := hmac.New(sha256.New, password)
		mac.Write(salt)
		var blockNum [4]byte
		binary.BigEndian.PutUint32(blockNum[:], uint32(block))
		mac.Write(blockNum[:])
		u := mac.Sum(nil)
		t := append([]byte(nil), u...)
		for i := 1; i < iterations; i++ {
			mac = hmac.New(sha256.New, password)
			mac.Write(u)
			u = mac.Sum(nil)
			for j := range t {
				t[j] ^= u[j]
			}
		}
		derived = append(derived, t...)
	}
	return derived[:keyLen]
}

// encryptPrivate 把私钥加密为单行文本（不含结尾换行）。
func encryptPrivate(priv ed25519.PrivateKey, passphrase string) (string, error) {
	if passphrase == "" {
		return "", fmt.Errorf("keys: 口令为空，拒绝加密私钥")
	}
	salt := make([]byte, saltSize)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("keys: 生成盐失败: %w", err)
	}
	nonce := make([]byte, nonceSize)
	if _, err := rand.Read(nonce); err != nil {
		return "", fmt.Errorf("keys: 生成 nonce 失败: %w", err)
	}
	key := pbkdf2SHA256([]byte(passphrase), salt, pbkdf2Iterations, 32)
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	ciphertext := gcm.Seal(nil, nonce, priv, []byte(EncryptedHeader))
	payload := append(append(append([]byte(nil), salt...), nonce...), ciphertext...)
	return EncryptedHeader + base64.StdEncoding.EncodeToString(payload), nil
}

// decryptPrivate 解密单行加密私钥文本；口令错误与文件损坏统一报错（不区分、不泄露细节）。
func decryptPrivate(text, passphrase string) (ed25519.PrivateKey, error) {
	if passphrase == "" {
		return nil, fmt.Errorf("keys: 私钥已口令加密，须经环境变量 %s 注入正确口令", PassphraseEnv)
	}
	payload, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(text, EncryptedHeader))
	if err != nil || len(payload) <= saltSize+nonceSize {
		return nil, fmt.Errorf("keys: 加密私钥文件损坏")
	}
	salt, nonce, ciphertext := payload[:saltSize], payload[saltSize:saltSize+nonceSize], payload[saltSize+nonceSize:]
	key := pbkdf2SHA256([]byte(passphrase), salt, pbkdf2Iterations, 32)
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	plain, err := gcm.Open(nil, nonce, ciphertext, []byte(EncryptedHeader))
	if err != nil {
		return nil, fmt.Errorf("keys: 私钥解密失败（口令错误或文件损坏），拒绝签发")
	}
	if len(plain) != ed25519.PrivateKeySize {
		return nil, fmt.Errorf("keys: 解密后私钥长度 %d 字节，应为 %d", len(plain), ed25519.PrivateKeySize)
	}
	return ed25519.PrivateKey(plain), nil
}

// IsEncryptedPrivate 判断私钥文件是否为口令加密格式（文件不存在返回 false）。
func IsEncryptedPrivate(path string) bool {
	data, err := os.ReadFile(path)
	if err != nil {
		return false
	}
	return strings.HasPrefix(strings.TrimSpace(string(data)), EncryptedHeader)
}

// LoadPrivateWithPassphrase 加载私钥：加密文件须口令解密，明文存量兼容直读。
// 返回值 encrypted 报告文件形态，供状态检查告警（明文存量应迁移）。
func LoadPrivateWithPassphrase(path, passphrase string) (priv ed25519.PrivateKey, encrypted bool, err error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, false, fmt.Errorf("keys: 读取密钥文件失败: %w", err)
	}
	text := strings.TrimSpace(string(data))
	if strings.HasPrefix(text, EncryptedHeader) {
		priv, err := decryptPrivate(text, passphrase)
		return priv, true, err
	}
	raw, err := base64.StdEncoding.DecodeString(text)
	if err != nil {
		return nil, false, fmt.Errorf("keys: %s 不是合法的 base64 密钥文件: %w", path, err)
	}
	if len(raw) != ed25519.PrivateKeySize {
		return nil, false, fmt.Errorf("keys: %s 私钥长度 %d 字节，应为 %d", path, len(raw), ed25519.PrivateKeySize)
	}
	return ed25519.PrivateKey(raw), false, nil
}

// SaveKeyPairToWithPassphrase 同 SaveKeyPairTo，但 passphrase 非空时私钥口令加密落盘。
func SaveKeyPairToWithPassphrase(privPath, pubPath string, priv ed25519.PrivateKey, pub ed25519.PublicKey, force bool, passphrase string) error {
	if passphrase == "" {
		return SaveKeyPairTo(privPath, pubPath, priv, pub, force)
	}
	encrypted, err := encryptPrivate(priv, passphrase)
	if err != nil {
		return err
	}
	return saveKeyPairContent(privPath, pubPath, priv, pub, force, []byte(encrypted+"\n"))
}

// EncryptPrivateInPlace 把现有明文私钥原地加密（原子 rename，0600，不留明文备份）。
// 已加密时校验口令可解后无操作返回；口令为空拒绝。
func EncryptPrivateInPlace(path, passphrase string) error {
	if passphrase == "" {
		return fmt.Errorf("keys: 未设置环境变量 %s，无法加密私钥", PassphraseEnv)
	}
	priv, encrypted, err := LoadPrivateWithPassphrase(path, passphrase)
	if err != nil {
		return err
	}
	if encrypted {
		return nil
	}
	text, err := encryptPrivate(priv, passphrase)
	if err != nil {
		return err
	}
	tmp, err := writeTemp(path, []byte(text+"\n"), 0o600)
	if err != nil {
		return fmt.Errorf("keys: 加密私钥落盘失败: %w", err)
	}
	defer os.Remove(tmp)
	if err := os.Rename(tmp, filepath.Clean(path)); err != nil {
		return fmt.Errorf("keys: 加密私钥安装失败: %w", err)
	}
	return nil
}
