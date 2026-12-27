package database

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/driver/sqlserver"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
	"gorm.io/gorm/schema"

	"kama/backend/pkg/adminserver/config"
	"kama/backend/pkg/logx"
)

const (
	slowQueryThreshold = 200 * time.Millisecond
	pingTimeout        = 10 * time.Second
)

// OpenDB 构造数据库连接。DSN 原样取自配置，支持 sqlite, mysql, postgres, sqlserver。
// 引导模式（database.driver 为空）使用进程内 SQLite，供初始化向导配置真实数据库。
func OpenDB(dbCfg config.Database, isSQLite bool) (*gorm.DB, error) {
	if strings.TrimSpace(dbCfg.Driver) == "" {
		return OpenMemorySQLite()
	}

	driver := strings.ToLower(strings.TrimSpace(dbCfg.Driver))
	gormCfg := &gorm.Config{
		NamingStrategy:    schema.NamingStrategy{SingularTable: false},
		AllowGlobalUpdate: false,
		PrepareStmt:       !isSQLite, // 纯 Go SQLite 驱动不开启预编译
		Logger: gormlogger.NewSlogLogger(logx.L(), gormlogger.Config{
			LogLevel:                  gormLogLevel(dbCfg.LogLevel),
			SlowThreshold:             slowQueryThreshold,
			IgnoreRecordNotFoundError: true,
			Colorful:                  false,
		}),
	}

	var dialector gorm.Dialector
	switch driver {
	case "sqlite":
		dsn, err := PrepareSQLitePath(dbCfg.DSN)
		if err != nil {
			return nil, err
		}
		dialector = sqlite.Open(dsn)
	case "mysql":
		dialector = mysql.Open(dbCfg.DSN)
	case "postgres":
		dialector = postgres.Open(dbCfg.DSN)
	case "sqlserver":
		dialector = sqlserver.Open(dbCfg.DSN)
	default:
		return nil, fmt.Errorf("database: unsupported driver %q", dbCfg.Driver)
	}

	db, err := gorm.Open(dialector, gormCfg)
	if err != nil {
		return nil, fmt.Errorf("database: open db(%s) failed: %w", driver, err)
	}

	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("database: get sql.DB handle failed: %w", err)
	}

	ConfigurePool(sqlDB, dbCfg, isSQLite)

	ctx, cancel := context.WithTimeout(context.Background(), pingTimeout)
	defer cancel()
	if err := sqlDB.PingContext(ctx); err != nil {
		return nil, fmt.Errorf("database: ping db(%s) failed: %w", driver, err)
	}

	return db, nil
}

// CloseDB 释放数据库连接池
func CloseDB(db *gorm.DB) error {
	if db == nil {
		return nil
	}
	sqlDB, err := db.DB()
	if err != nil {
		return fmt.Errorf("database: get sql.DB handle failed: %w", err)
	}
	if err := sqlDB.Close(); err != nil {
		return fmt.Errorf("database: close db pool failed: %w", err)
	}
	return nil
}

func gormLogLevel(level string) gormlogger.LogLevel {
	switch strings.ToLower(strings.TrimSpace(level)) {
	case "silent":
		return gormlogger.Silent
	case "error":
		return gormlogger.Error
	case "info":
		return gormlogger.Info
	default:
		return gormlogger.Warn
	}
}
