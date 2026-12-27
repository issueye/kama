// Package hashx 提供口令散列（bcrypt），供种子数据与认证/用户接口共用。
// cost 固定为 bcrypt 默认值，避免各模块自选强度。
package hashx

import (
	"errors"
	"fmt"

	"golang.org/x/crypto/bcrypt"
)

var (
	// ErrInvalidHash 表示库中摘要本身不可用（空值或被截断），与"密码错误"语义不同。
	ErrInvalidHash = errors.New("hashx: 口令摘要非法")
	// ErrMismatchedPassword 表示明文与摘要不匹配，调用方据此返回 A0210/A0411。
	ErrMismatchedPassword = errors.New("hashx: 口令不匹配")
)

// Hash 生成口令摘要。cost 固定为 bcrypt 默认值，避免各模块自选强度。
func Hash(plain string) (string, error) {
	if plain == "" {
		return "", errors.New("hashx: 口令不能为空")
	}
	b, err := bcrypt.GenerateFromPassword([]byte(plain), bcrypt.DefaultCost)
	if err != nil {
		return "", fmt.Errorf("hashx: 生成口令摘要失败: %w", err)
	}
	return string(b), nil
}

// Match 校验明文与摘要；不匹配返回 ErrMismatchedPassword，摘要非法返回 ErrInvalidHash。
func Match(hash, plain string) error {
	if hash == "" || plain == "" {
		return ErrInvalidHash
	}
	err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(plain))
	switch {
	case err == nil:
		return nil
	case errors.Is(err, bcrypt.ErrMismatchedHashAndPassword):
		return ErrMismatchedPassword
	default:
		return ErrInvalidHash
	}
}
