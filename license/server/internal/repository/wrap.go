// Package repository 是唯一允许直接使用 GORM 的层：
// 只做数据访问——查询、分页、唯一性预检、关联表事务，不含业务规则也不认业务错误码。
//
// 上层（service）通过包级哨兵 ErrNotFound / ErrDuplicate 判断结果，再映射成业务码。
package repository

import (
	"errors"
	"strings"

	"gorm.io/gorm"
)

// 哨兵错误：repository 只报告"有没有"和"撞没撞唯一键"。
var (
	// ErrNotFound 表示按主键/唯一键未命中。
	ErrNotFound = errors.New("repository: 记录不存在")
	// ErrDuplicate 表示写入撞上了数据库唯一索引。
	ErrDuplicate = errors.New("repository: 唯一键冲突")
)

// wrap 把 GORM 的实现细节翻译成本包哨兵，避免 gorm 泄漏到 service。
func wrap(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return ErrNotFound
	case isDuplicateKey(err):
		return ErrDuplicate
	default:
		return err
	}
}

// isDuplicateKey：连接池未开启 GORM 的 TranslateError（方言行为不一致），
// 只能按驱动原文判断。措辞覆盖 SQLite / MySQL / PostgreSQL / SQL Server。
func isDuplicateKey(err error) bool {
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

// like 把用户输入包成 CONTAINS 语义的 LIKE 参数。
// 值以占位符下发（不拼接 SQL），因此通配符只影响匹配范围，不构成注入。
func like(raw string) string {
	return "%" + strings.TrimSpace(raw) + "%"
}
