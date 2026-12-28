// Package license 是授权签发与验签共用的内核：载荷定义、业务校验与 Ed25519 编解码。
// 签发端（license）与各产品验签端（如 bi）都引用本包，格式契约逐字节一致——
// 验签方持有公钥，签名对象是文件内解码后的载荷原始字节，不做任何重序列化。
//
// 本包不内置任何产品的配额/功能白名单：产品差异全部由注册文件（license-registry.json）
// 声明，签发时经 ValidateAgainstRegistry 校验。
package license

import "time"

// Magic 是 V1 存量授权文件首段固定标识，完整格式：KAMA-LICENSE-V1.<payload>.<signature>。
// V1 签名对象为载荷原始字节（历史口径，永不改变）；新签发默认 V2（见 MagicV2）。
// 它标识签发体系而不是某个产品：同一签发端为所有产品签出的文件都以它开头。
const Magic = "KAMA-LICENSE-V1"

// MagicV2 是 V2 授权文件首段标识。V2 签名对象为 MagicV2 + "." + 载荷原始字节
// （域分离：Magic 纳入签名，V1/V2 签名不可跨格式重放），载荷尾部携带 kid 与 seq。
const MagicV2 = "KAMA-LICENSE-V2"

// FormatVersion 是 V1 载荷版本（存量兼容）；新签发使用 FormatVersionV2。
const FormatVersion = 1

// FormatVersionV2 是当前新签发载荷版本，签发时由工具强制写入。
const FormatVersionV2 = 2

// Payload 是授权文件载荷，json.Marshal 的字段顺序即文件内的字节顺序。
// 千万不要调整既有字段顺序；新增字段只能尾部追加且必须 omitempty，否则 V1 存量字节布局改变。
type Payload struct {
	V            int            `json:"v"`                      // 1 = V1 存量；2 = V2（kid/seq + 域分离签名）
	System       string         `json:"system,omitempty"`       // 目标产品标识（注册文件的 system，如 "bi"）；省略 = 通用授权
	LicenseID    string         `json:"licenseId"`              // 非空，如 "BI-7K2M-4XQ9-2026-0001"
	Edition      string         `json:"edition"`                // 版本键（如 free | professional | enterprise，以产品注册文件为准）
	Licensee     string         `json:"licensee"`               // 授权对象
	Quotas       map[string]int `json:"quotas,omitempty"`       // 配额覆盖（键以产品注册文件 quotaDefs 为准）
	Features     []string       `json:"features,omitempty"`     // 功能键列表（以产品注册文件 featureDefs 为准）
	IssuedAt     time.Time      `json:"issuedAt"`               // 签发时间
	ExpiresAt    *time.Time     `json:"expiresAt"`              // null = 永久授权
	Fingerprints []string       `json:"fingerprints,omitempty"` // 机器指纹（32 位 hex），空 = 不绑机
	Notes        string         `json:"notes,omitempty"`        // 备注
	// 以下两字段只出现在 V2 载荷尾部（omitempty 保证 V1 序列化字节与历史逐字节一致）。
	Kid string `json:"kid,omitempty"` // 签发公钥标识：SHA-256(公钥) 前 8 字节 hex（KeyID），多钥轮换时选钥
	Seq int64  `json:"seq,omitempty"` // 签发单调序号（签发端全局递增），验签端防降级/防重放
}
