package database

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
	"gorm.io/gorm/schema"
)

// OpenMemorySQLite 创建进程内纯 Go SQLite 数据库（免 CGO，跨平台友好），常用于引导模式或测试。
func OpenMemorySQLite() (*gorm.DB, error) {
	gormCfg := &gorm.Config{
		NamingStrategy:    schema.NamingStrategy{SingularTable: false},
		AllowGlobalUpdate: false,
		PrepareStmt:       false, // glebarez/sqlite 在预编译语句上存在兼容问题，关闭 PrepareStmt
		Logger:            gormlogger.Default.LogMode(gormlogger.Warn),
	}
	db, err := gorm.Open(sqlite.Open(":memory:"), gormCfg)
	if err != nil {
		return nil, fmt.Errorf("database: open memory sqlite failed: %w", err)
	}

	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("database: get sql.DB handle failed: %w", err)
	}
	sqlDB.SetMaxOpenConns(1)
	sqlDB.SetMaxIdleConns(1)

	return db, nil
}

// PrepareSQLitePath 保证库文件所在目录存在，使空目录也能首次启动成功。
func PrepareSQLitePath(dsn string) (string, error) {
	dsn = strings.TrimSpace(dsn)
	if dsn == "" {
		return "", fmt.Errorf("database: sqlite dsn cannot be empty")
	}
	if strings.Contains(dsn, ":memory:") || strings.Contains(dsn, "file::memory") {
		return dsn, nil
	}

	path := strings.TrimPrefix(dsn, "file:")
	if cut, _, found := strings.Cut(path, "?"); found {
		path = cut
	}
	if dir := filepath.Dir(path); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o750); err != nil {
			return "", fmt.Errorf("database: create sqlite data dir %s failed: %w", dir, err)
		}
	}
	return dsn, nil
}
