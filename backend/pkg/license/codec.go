// codec.go 实现授权文件的三段编解码：Parse（仅解码）/ Verify（验签解码）/ Sign（签发编码）。
// 与各产品验签端的关键约定：
//   - 三段以英文句点分隔，段内均为 base64.RawURLEncoding（无填充）；
//   - V1（存量）：签名对象是文件内解码出的载荷原始字节，历史口径永不改变；
//   - V2（新签发）：签名对象是 MagicV2 + "." + 载荷原始字节（域分离），
//     载荷尾部携带 kid（选钥）与 seq（防降级）；
//   - 签名后绝不重序列化载荷，否则字段顺序/空白差异会导致验签失败；
//   - 解析硬化（P3-3）：文本/载荷大小上限、签名长度固定、重复键拒绝、未知字段拒绝。
package license

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"strings"
)

// 解析大小上限：正常授权载荷为数百字节，上限只拦截异常/恶意输入的资源消耗。
const (
	MaxTokenBytes   = 64 * 1024 // 授权文件文本上限
	MaxPayloadBytes = 32 * 1024 // 解码后载荷 JSON 上限
)

// KeyID 返回公钥标识 kid：SHA-256(公钥) 前 8 字节的 hex（与两端 keyFingerprint 同口径）。
func KeyID(pub ed25519.PublicKey) string {
	sum := sha256.Sum256(pub)
	return hex.EncodeToString(sum[:8])
}

// splitToken 拆封授权文件为格式版本、载荷字节与签名字节，供 Parse/Verify 共用。
func splitToken(text string) (int, []byte, []byte, error) {
	text = strings.TrimSpace(text)
	if len(text) > MaxTokenBytes {
		return 0, nil, nil, fmt.Errorf("%w: 授权文件超过大小上限 %d 字节", ErrInvalidLicense, MaxTokenBytes)
	}
	parts := strings.Split(text, ".")
	if len(parts) != 3 || (parts[0] != Magic && parts[0] != MagicV2) {
		return 0, nil, nil, fmt.Errorf("%w: 格式须为 %s.<payload>.<signature> 或 %s.<payload>.<signature>", ErrInvalidLicense, Magic, MagicV2)
	}
	version := FormatVersion
	if parts[0] == MagicV2 {
		version = FormatVersionV2
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return 0, nil, nil, fmt.Errorf("%w: 载荷不是合法 base64url: %v", ErrInvalidLicense, err)
	}
	if len(payloadBytes) > MaxPayloadBytes {
		return 0, nil, nil, fmt.Errorf("%w: 载荷超过大小上限 %d 字节", ErrInvalidLicense, MaxPayloadBytes)
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return 0, nil, nil, fmt.Errorf("%w: 签名不是合法 base64url: %v", ErrInvalidLicense, err)
	}
	if len(sig) != ed25519.SignatureSize {
		return 0, nil, nil, fmt.Errorf("%w: 签名长度 %d 字节，应为 %d", ErrInvalidLicense, len(sig), ed25519.SignatureSize)
	}
	return version, payloadBytes, sig, nil
}

// decodePayload 严格解码载荷：重复键拒绝、未知字段拒绝、尾随数据拒绝，
// 且载荷 v 必须与文件 Magic 版本一致（防 V1/V2 混淆重放）。
func decodePayload(version int, payloadBytes []byte) (*Payload, error) {
	if err := rejectDuplicateKeys(payloadBytes); err != nil {
		return nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(payloadBytes))
	dec.DisallowUnknownFields()
	var p Payload
	if err := dec.Decode(&p); err != nil {
		return nil, fmt.Errorf("%w: 载荷 JSON 解析失败: %v", ErrInvalidLicense, err)
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, fmt.Errorf("%w: 载荷 JSON 含尾随数据", ErrInvalidLicense)
	}
	if p.V != version {
		return nil, fmt.Errorf("%w: 载荷版本 v=%d 与文件格式 V%d 不一致", ErrInvalidLicense, p.V, version)
	}
	if err := Validate(&p); err != nil {
		return nil, err
	}
	return &p, nil
}

// rejectDuplicateKeys 用 Decoder token 流扫描任意层级对象的重复键。
// encoding/json 默认「后者覆盖前者」，重复键可让不同解析器看到不同载荷，必须拒绝。
func rejectDuplicateKeys(data []byte) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	if err := scanValue(dec); err != nil {
		if err == errDuplicateKey {
			return fmt.Errorf("%w: 载荷 JSON 含重复键", ErrInvalidLicense)
		}
		return fmt.Errorf("%w: 载荷 JSON 解析失败: %v", ErrInvalidLicense, err)
	}
	return nil
}

var errDuplicateKey = fmt.Errorf("duplicate key")

func scanValue(dec *json.Decoder) error {
	tok, err := dec.Token()
	if err != nil {
		return err
	}
	delim, ok := tok.(json.Delim)
	if !ok {
		return nil // 标量
	}
	switch delim {
	case '{':
		seen := map[string]struct{}{}
		for dec.More() {
			ktok, err := dec.Token()
			if err != nil {
				return err
			}
			key, _ := ktok.(string)
			if _, dup := seen[key]; dup {
				return errDuplicateKey
			}
			seen[key] = struct{}{}
			if err := scanValue(dec); err != nil {
				return err
			}
		}
		_, err := dec.Token() // '}'
		return err
	case '[':
		for dec.More() {
			if err := scanValue(dec); err != nil {
				return err
			}
		}
		_, err := dec.Token() // ']'
		return err
	default:
		return fmt.Errorf("unexpected delimiter %v", delim)
	}
}

// Parse 拆封并校验载荷结构，不验签（供 show 无公钥时展示、以及测试构造非法载荷）。
// V1/V2 均可解析；解析结果在验签前不可信。
func Parse(text string) (*Payload, []byte, error) {
	version, payloadBytes, _, err := splitToken(text)
	if err != nil {
		return nil, nil, err
	}
	p, err := decodePayload(version, payloadBytes)
	if err != nil {
		return nil, nil, err
	}
	return p, payloadBytes, nil
}

// signedBytes 返回某格式版本的签名对象：V1 为载荷原始字节（存量口径），
// V2 为 MagicV2 + "." + 载荷原始字节（域分离）。
func signedBytes(version int, payloadBytes []byte) []byte {
	if version == FormatVersionV2 {
		out := make([]byte, 0, len(MagicV2)+1+len(payloadBytes))
		out = append(out, MagicV2...)
		out = append(out, '.')
		out = append(out, payloadBytes...)
		return out
	}
	return payloadBytes
}

// verifyWith 用单把公钥验签：V2 另要求载荷 kid 与该公钥 KeyID 一致（kid 绑钥，
// 防止把授权改挂到另一把已登记公钥名下）。调用方已完成结构解码。
func verifyWith(pub ed25519.PublicKey, version int, payloadBytes, sig []byte, p *Payload) bool {
	if len(pub) != ed25519.PublicKeySize {
		return false
	}
	if version == FormatVersionV2 && p.Kid != KeyID(pub) {
		return false
	}
	return ed25519.Verify(pub, signedBytes(version, payloadBytes), sig)
}

// Verify 先验签再返回载荷（结构校验在 decodePayload 内完成）。
// V1 存量与 V2 新格式均可验；V2 的 kid 必须与 pub 对应。
func Verify(pub ed25519.PublicKey, text string) (*Payload, error) {
	version, payloadBytes, sig, err := splitToken(text)
	if err != nil {
		return nil, err
	}
	// V1 存量口径：先验签后解析（篡改一律报验签失败，与历史行为一致）。
	// V2 须先解码取 kid 选钥/绑钥，再验签；解码已做大小/重复键/未知字段硬化。
	if version == FormatVersion {
		if len(pub) != ed25519.PublicKeySize || !ed25519.Verify(pub, payloadBytes, sig) {
			return nil, fmt.Errorf("%w: Ed25519 验签失败", ErrInvalidLicense)
		}
		return decodePayload(version, payloadBytes)
	}
	p, err := decodePayload(version, payloadBytes)
	if err != nil {
		return nil, err
	}
	if !verifyWith(pub, version, payloadBytes, sig, p) {
		return nil, fmt.Errorf("%w: Ed25519 验签失败", ErrInvalidLicense)
	}
	return p, nil
}

// VerifyAny 多公钥验签（密钥轮换重叠期）：V2 按 kid 优先选钥，未命中再逐把尝试；
// V1 无 kid，逐把尝试。返回载荷与命中的公钥（供状态页显示实际验签钥指纹）。
// 任一把验过即成功；全部失败才报错——旧钥授权在轮换后不中断。
func VerifyAny(pubs []ed25519.PublicKey, text string) (*Payload, ed25519.PublicKey, error) {
	version, payloadBytes, sig, err := splitToken(text)
	if err != nil {
		return nil, nil, err
	}
	if version == FormatVersion {
		for _, pub := range pubs {
			if len(pub) == ed25519.PublicKeySize && ed25519.Verify(pub, payloadBytes, sig) {
				p, err := decodePayload(version, payloadBytes)
				if err != nil {
					return nil, nil, err
				}
				return p, pub, nil
			}
		}
		return nil, nil, fmt.Errorf("%w: Ed25519 验签失败（已登记 %d 把公钥均不匹配）", ErrInvalidLicense, len(pubs))
	}
	p, err := decodePayload(version, payloadBytes)
	if err != nil {
		return nil, nil, err
	}
	// kid 命中者排前（快速路径），其余保持登记顺序逐把尝试。
	ordered := make([]ed25519.PublicKey, 0, len(pubs))
	for _, pub := range pubs {
		if version == FormatVersionV2 && len(pub) == ed25519.PublicKeySize && KeyID(pub) == p.Kid {
			ordered = append([]ed25519.PublicKey{pub}, ordered...)
		} else {
			ordered = append(ordered, pub)
		}
	}
	for _, pub := range ordered {
		if verifyWith(pub, version, payloadBytes, sig, p) {
			return p, pub, nil
		}
	}
	return nil, nil, fmt.Errorf("%w: Ed25519 验签失败（已登记 %d 把公钥均不匹配）", ErrInvalidLicense, len(pubs))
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

// Sign 按载荷版本签发：V=1 走存量 V1 口径（仅兼容/测试），V=2 走 V2 域分离口径
// （调用方须已填 kid=KeyID(公钥) 与单调 seq；新签发一律 V2，见 SignV2）。
// 调用方须先通过 ValidateForIssue；本函数只管编码与签名，不做业务判断。
func Sign(priv ed25519.PrivateKey, p *Payload) (string, []byte, error) {
	if len(priv) != ed25519.PrivateKeySize {
		return "", nil, fmt.Errorf("license: 私钥长度 %d 字节，应为 %d", len(priv), ed25519.PrivateKeySize)
	}
	if p == nil {
		return "", nil, fmt.Errorf("%w: 载荷为空", ErrInvalidLicense)
	}
	// 不在此做结构校验：签发闸门是 ValidateForIssue/ValidateAgainstRegistry，
	// 本函数保持纯编码（测试亦需构造非法载荷验证验签端拒绝）。
	payloadBytes, err := Marshal(p)
	if err != nil {
		return "", nil, err
	}
	sig := ed25519.Sign(priv, signedBytes(p.V, payloadBytes))
	magic := Magic
	if p.V == FormatVersionV2 {
		magic = MagicV2
	}
	token := magic + "." +
		base64.RawURLEncoding.EncodeToString(payloadBytes) + "." +
		base64.RawURLEncoding.EncodeToString(sig)
	return token, payloadBytes, nil
}

// SignV2 是新签发入口：强制 V=2 并写入 kid=KeyID(签发公钥)，seq 由调用方
// 从单调计数器取得（须为正，防降级依据）。载荷其余字段由调用方填充并先行校验。
func SignV2(priv ed25519.PrivateKey, p *Payload, seq int64) (string, []byte, error) {
	if len(priv) != ed25519.PrivateKeySize {
		return "", nil, fmt.Errorf("license: 私钥长度 %d 字节，应为 %d", len(priv), ed25519.PrivateKeySize)
	}
	if p == nil {
		return "", nil, fmt.Errorf("%w: 载荷为空", ErrInvalidLicense)
	}
	if seq <= 0 {
		return "", nil, fmt.Errorf("%w: V2 签发 seq 必须为正（单调递增）", ErrInvalidLicense)
	}
	p.V = FormatVersionV2
	p.Kid = KeyID(priv.Public().(ed25519.PublicKey))
	p.Seq = seq
	return Sign(priv, p)
}
