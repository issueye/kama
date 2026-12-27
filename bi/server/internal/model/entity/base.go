// Package entity 定义元数据库的持久化对象（PO），字段与 DOC-02 §3.1 逐条对应。
package entity

import (
	"time"

	"gorm.io/gorm"
)

// Base 是所有表共有的主键与审计字段。deleted_at 非空即视为已删除，查询一律由 GORM 自动过滤。
type Base struct {
	ID        uint           `gorm:"primaryKey" json:"id"`
	CreatedAt time.Time      `json:"createdAt"`
	UpdatedAt time.Time      `json:"updatedAt"`
	DeletedAt gorm.DeletedAt `gorm:"index" json:"-"`
}
