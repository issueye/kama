// Package license 是授权签发与验签共用的内核：载荷定义、业务校验与 Ed25519 编解码。
// 签发端（license）与各产品验签端（如 bi）都引用本包，格式契约逐字节一致——
// 验签方持有公钥，签名对象是文件内解码后的载荷原始字节，不做任何重序列化。
//
// 本包不内置任何产品的配额/功能白名单：产品差异全部由注册文件（license-registry.json）
// 声明，签发时经 ValidateAgainstRegistry 校验。
package license

import "time"

// Magic 是授权文件首段固定标识，完整格式：KAMA-LICENSE-V1.<payload>.<signature>。
// 它标识签发体系而不是某个产品：同一签发端为所有产品签出的文件都以它开头。
const Magic = "KAMA-LICENSE-V1"

// FormatVersion 是当前载荷版本；签发时由工具强制写入，不随输入 JSON 传入值浮动。
const FormatVersion = 1

// Payload 是授权文件载荷，json.Marshal 的字段顺序即文件内的字节顺序。
// 千万不要调整字段顺序或增删字段：会改变签发字节布局，与验签端语义脱钩。
type Payload struct {
	V            int            `json:"v"`                      // 恒为 1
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
}
