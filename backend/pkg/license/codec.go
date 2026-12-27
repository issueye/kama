// codec.go 实现授权文件的三段编解码：Parse（仅解码）/ Verify（验签解码）/ Sign（签发编码）。
// 与各产品验签端的关键约定：
//   - 三段以英文句点分隔，段内均为 base64.RawURLEncoding（无填充）；
//   - Ed25519 签名的对象是文件内解码出的载荷原始字节——签名后绝不重序列化载荷，
//     否则字段顺序/空白差异会导致验签失败。
package license

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
)

// splitToken 拆封授权文件为载荷字节与签名字节，供 Parse/Verify 共用。
func splitToken(text string) ([]byte, []byte, error) {
	parts := strings.Split(strings.TrimSpace(text), ".")
	if len(parts) != 3 || parts[0] != Magic {
		return nil, nil, fmt.Errorf("%w: 格式须为 %s.<payload>.<signature>", ErrInvalidLicense, Magic)
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, nil, fmt.Errorf("%w: 载荷不是合法 base64url: %v", ErrInvalidLicense, err)
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return nil, nil, fmt.Errorf("%w: 签名不是合法 base64url: %v", ErrInvalidLicense, err)
	}
	return payloadBytes, sig, nil
}

// Parse 拆封并校验载荷结构，不验签（供 show 无公钥时展示、以及测试构造非法载荷）。
func Parse(text string) (*Payload, []byte, error) {
	payloadBytes, _, err := splitToken(text)
	if err != nil {
		return nil, nil, err
	}
	var p Payload
	if err := json.Unmarshal(payloadBytes, &p); err != nil {
		return nil, nil, fmt.Errorf("%w: 载荷 JSON 解析失败: %v", ErrInvalidLicense, err)
	}
	if err := Validate(&p); err != nil {
		return nil, nil, err
	}
	return &p, payloadBytes, nil
}

// Verify 先用公钥对载荷原始字节做 Ed25519 验签，再做结构校验，两关全过才返回载荷。
func Verify(pub ed25519.PublicKey, text string) (*Payload, error) {
	payloadBytes, sig, err := splitToken(text)
	if err != nil {
		return nil, err
	}
	if len(pub) != ed25519.PublicKeySize || !ed25519.Verify(pub, payloadBytes, sig) {
		return nil, fmt.Errorf("%w: Ed25519 验签失败", ErrInvalidLicense)
	}
	var p Payload
	if err := json.Unmarshal(payloadBytes, &p); err != nil {
		return nil, fmt.Errorf("%w: 载荷 JSON 解析失败: %v", ErrInvalidLicense, err)
	}
	if err := Validate(&p); err != nil {
		return nil, err
	}
	return &p, nil
}

// Marshal 返回载荷的**规范序列化**字节：它既是签发时的签名字节，也是比对历史授权是否被改动的基准。
//
// 全仓只有这一处负责载荷序列化——字段顺序、map 键排序、时间格式全部由 encoding/json 依结构体定义决定。
// 任何"换个方式再 marshal 一次"的写法都可能改变字节布局，导致历史授权验签失败；
// 需要载荷字节时（签发、响应、测试）一律调用本函数。
func Marshal(p *Payload) ([]byte, error) {
	if p == nil {
		return nil, fmt.Errorf("%w: 载荷为空", ErrInvalidLicense)
	}
	payloadBytes, err := json.Marshal(p)
	if err != nil {
		return nil, fmt.Errorf("license: 载荷序列化失败: %w", err)
	}
	return payloadBytes, nil
}

// Sign 序列化载荷并用私钥签名，返回可直接落盘的单行授权文件与载荷原始字节。
// 调用方须先通过 ValidateForIssue；本函数只管编码与签名，不做业务判断。
func Sign(priv ed25519.PrivateKey, p *Payload) (string, []byte, error) {
	if len(priv) != ed25519.PrivateKeySize {
		return "", nil, fmt.Errorf("license: 私钥长度 %d 字节，应为 %d", len(priv), ed25519.PrivateKeySize)
	}
	payloadBytes, err := Marshal(p)
	if err != nil {
		return "", nil, err
	}
	sig := ed25519.Sign(priv, payloadBytes)
	token := Magic + "." +
		base64.RawURLEncoding.EncodeToString(payloadBytes) + "." +
		base64.RawURLEncoding.EncodeToString(sig)
	return token, payloadBytes, nil
}
