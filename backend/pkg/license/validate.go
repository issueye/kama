// validate.go 承载两道校验闸门：
//   - Validate：与注册表无关的载荷结构与通用安全校验；
//   - ValidateForIssue：在通用校验之上增加签发时的时间窗与机器指纹格式检查。
//
// edition、配额键和功能键的业务白名单属于注册文件，不在这里硬编码；调用方应在
// 签发/验签业务链路上配合 ValidateAgainstRegistry 使用。
package license

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
)

// ErrInvalidLicense 对应载荷结构不合法。
var ErrInvalidLicense = errors.New("license: 授权载荷不合法")

// ErrIssueRejected 标识"结构合法但签发侧政策拒绝"的高危操作拦截。
var ErrIssueRejected = errors.New("license: 签发校验未通过")

// fingerprintRe 限定机器指纹格式：32 位十六进制。
var fingerprintRe = regexp.MustCompile(`^[0-9a-fA-F]{32}$`)

// identifierRe 约束载荷与注册表中可跨系统传递的键名，避免空白、路径穿越等
// 不安全字符进入授权元数据。大小写字母均允许，以兼容既有 camelCase 配额键。
var identifierRe = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_-]*$`)

func validateIdentifier(kind, value string) error {
	if !identifierRe.MatchString(value) {
		return fmt.Errorf("%s 名称 %q 非法（须以字母开头，仅含字母、数字、下划线或连字符）", kind, value)
	}
	return nil
}

// Validate 校验不依赖具体业务系统的结构与通用安全约束：
// 版本、licenseId、edition/配额/功能键的命名、配额取值以及时间窗先后关系。
// 具体 edition/配额键/功能键是否存在，必须交给 ValidateAgainstRegistry 判断。
func Validate(p *Payload) error {
	if p == nil {
		return fmt.Errorf("%w: 载荷为空", ErrInvalidLicense)
	}
	if p.V != FormatVersion && p.V != FormatVersionV2 {
		return fmt.Errorf("%w: 不支持的凭证版本 v=%d", ErrInvalidLicense, p.V)
	}
	if p.V == FormatVersion && (p.Kid != "" || p.Seq != 0) {
		return fmt.Errorf("%w: V1 载荷不得携带 kid/seq（V2 字段）", ErrInvalidLicense)
	}
	if p.V == FormatVersionV2 {
		if len(p.Kid) != 16 || !isLowerHex(p.Kid) {
			return fmt.Errorf("%w: V2 载荷 kid 非法（应为公钥指纹 16 位 hex）", ErrInvalidLicense)
		}
		if p.Seq < 0 {
			return fmt.Errorf("%w: V2 载荷 seq 不得为负", ErrInvalidLicense)
		}
	}
	if strings.TrimSpace(p.LicenseID) == "" {
		return fmt.Errorf("%w: licenseId 不能为空", ErrInvalidLicense)
	}
	if err := validateIdentifier("edition", p.Edition); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidLicense, err)
	}
	if p.System != "" {
		if err := validateIdentifier("system", p.System); err != nil {
			return fmt.Errorf("%w: %v", ErrInvalidLicense, err)
		}
	}
	for key, limit := range p.Quotas {
		if err := validateIdentifier("配额键", key); err != nil {
			return fmt.Errorf("%w: %v", ErrInvalidLicense, err)
		}
		// 0 无法表达"无上限"也不该表达"一项不给"，属典型笔误，直接拒绝。
		if limit == 0 || limit < -1 {
			return fmt.Errorf("%w: 配额 %q 取值非法（须为正数或 -1 无限）", ErrInvalidLicense, key)
		}
	}
	seenFeatures := make(map[string]struct{}, len(p.Features))
	for _, f := range p.Features {
		if err := validateIdentifier("功能键", f); err != nil {
			return fmt.Errorf("%w: %v", ErrInvalidLicense, err)
		}
		if _, ok := seenFeatures[f]; ok {
			return fmt.Errorf("%w: 功能键 %q 重复", ErrInvalidLicense, f)
		}
		seenFeatures[f] = struct{}{}
	}
	if p.ExpiresAt != nil && !p.IssuedAt.IsZero() && p.ExpiresAt.Before(p.IssuedAt) {
		return fmt.Errorf("%w: expiresAt 早于 issuedAt", ErrInvalidLicense)
	}
	return nil
}

// ValidateForIssue 是签发前的通用安全闸门：
//   - expiresAt 必须晚于 issuedAt 且晚于当前时间；
//   - 机器指纹必须为 32 位 hex。
//
// edition 及其配额/功能集合不在此处判断；由 ValidateAgainstRegistry 按注册文件校验。
func ValidateForIssue(p *Payload, now time.Time) error {
	if p == nil {
		return fmt.Errorf("%w: 载荷为空", ErrInvalidLicense)
	}
	if p.ExpiresAt != nil {
		if p.ExpiresAt.IsZero() {
			return fmt.Errorf("%w: expiresAt 为零值；如需永久授权请省略该字段或填 null", ErrIssueRejected)
		}
		if !p.ExpiresAt.After(p.IssuedAt) {
			return fmt.Errorf("%w: expiresAt 必须晚于 issuedAt", ErrIssueRejected)
		}
		if !p.ExpiresAt.After(now) {
			return fmt.Errorf("%w: expiresAt 早于或等于当前时间，禁止签发即刻过期的授权", ErrIssueRejected)
		}
	}
	if err := Validate(p); err != nil {
		return err
	}
	for _, fp := range p.Fingerprints {
		if !fingerprintRe.MatchString(fp) {
			return fmt.Errorf("%w: 机器指纹 %q 非法，应为 32 位十六进制", ErrIssueRejected, fp)
		}
	}
	return nil
}

// NormalizeTimes 将签发/到期时间规整为 UTC 秒级精度：
// 序列化字节更短更稳定，也避免时区写法差异给联调对账带来困扰。
func NormalizeTimes(p *Payload) {
	p.IssuedAt = p.IssuedAt.UTC().Truncate(time.Second)
	if p.ExpiresAt != nil {
		t := p.ExpiresAt.UTC().Truncate(time.Second)
		p.ExpiresAt = &t
	}
}

// isLowerHex 判断字符串是否为小写 hex（kid 口径：KeyID 输出小写）。
func isLowerHex(s string) bool {
	for _, r := range s {
		if !(r >= '0' && r <= '9' || r >= 'a' && r <= 'f') {
			return false
		}
	}
	return len(s) > 0
}
