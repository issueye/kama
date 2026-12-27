package di

import (
	"github.com/samber/do"
	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/config"
)

// DB 从容器中提取 *gorm.DB 实例
func DB(i *do.Injector) *gorm.DB {
	return do.MustInvoke[*gorm.DB](i)
}

// Cfg 从容器中提取 *config.Config 实例
func Cfg(i *do.Injector) *config.Config {
	return do.MustInvoke[*config.Config](i)
}
