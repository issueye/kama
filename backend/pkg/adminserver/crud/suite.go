package crud

import (
	"gorm.io/gorm"
	"kama/backend/pkg/pagex"
)

// PageResult 是 pagex.PageResult[T] 的通用泛型别名
type PageResult[T any] = pagex.PageResult[T]

// Page 是 pagex.PageResult[T] 的别名，便于以更简短的名字消费返回的分页实体
type Page[T any] = pagex.PageResult[T]

// Suite 是集成了泛型 Repository、Service、Handler 的一站式 CRUD 套件
type Suite[T any] struct {
	Repo    *Repository[T]
	Service *Service[T]
	Handler *Handler[T]
}

// NewSuite 创建全套 CRUD 套件对象，支持几行代码快速完成业务初始化
func NewSuite[T any](db *gorm.DB, opts ...ServiceOption[T]) *Suite[T] {
	repo := NewRepository[T](db)
	svc := NewService[T](repo, opts...)
	h := NewHandler[T](svc)
	return &Suite[T]{
		Repo:    repo,
		Service: svc,
		Handler: h,
	}
}
