package entity

import (
	"time"

	"gorm.io/gorm"
)

// BaseModel 统一主键与时间戳规范。软删除 deleted_at 建立索引，未删除查询由 GORM 自动过滤。
type BaseModel struct {
	ID        uint           `gorm:"primaryKey" json:"id"`
	CreatedAt time.Time      `json:"createdAt"`
	UpdatedAt time.Time      `json:"updatedAt"`
	DeletedAt gorm.DeletedAt `gorm:"index" json:"-"`
}

// Base 为 BaseModel 的别名，便于与现有代码习惯兼容。
type Base = BaseModel
