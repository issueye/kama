package repository

import (
	"errors"
	"strings"

	"gorm.io/gorm"
)

// 哨兵错误：repository 只报告"有没有"和"撞没撞唯一键"。
var (
	// ErrNotFound 表示按主键/唯一键未命中（含已被软删的行）。
	ErrNotFound = errors.New("repository: 记录不存在")
	// ErrDuplicate 表示写入撞上了数据库唯一索引。
	ErrDuplicate = errors.New("repository: 唯一键冲突")
)

// Wrap 把 GORM 的实现细节翻译成本包哨兵，避免 gorm 泄漏到 service。
func Wrap(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return ErrNotFound
	case IsDuplicateKey(err):
		return ErrDuplicate
	default:
		return err
	}
}

// IsDuplicateKey 覆盖 SQLite / MySQL / PostgreSQL / SQL Server 的唯一索引冲突错误信息。
func IsDuplicateKey(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	for _, hint := range []string{
		"unique constraint", "unique index", "unique violation",
		"duplicate entry", "duplicate key", "already exists", "unique key",
	} {
		if strings.Contains(msg, hint) {
			return true
		}
	}
	return false
}

// Like 把用户输入包成 CONTAINS 语义的 LIKE 参数（参数化下发）。
func Like(raw string) string {
	return "%" + strings.TrimSpace(raw) + "%"
}
