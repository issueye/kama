// Package gormx 提供元数据库的 GORM 连接构建：四种方言统一开关、
// 连接池参数、慢查询日志与启动探活。各服务的 di 层只需把配置映射成 Options。
//
// 引导模式：Driver 为空时使用进程内 SQLite（:memory:），供初始化向导
// 配置真实数据库前完成首次启动。
package gormx

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/driver/sqlserver"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"
	"gorm.io/gorm/schema"

	"kama/backend/pkg/logx"
)

const (
	slowQueryThreshold = 200 * time.Millisecond
	pingTimeout        = 10 * time.Second
)

// Options 是与具体服务配置解耦的连接参数。
type Options struct {
	Driver string // sqlite|mysql|postgres|sqlserver；空串 = 引导模式（进程内 SQLite）
	DSN    string // 引导模式下忽略

	LogLevel       string // silent|error|warn(默认)|info
	MaxOpen        int
	MaxIdle        int
	MaxLifetimeMin int
}

// Open 按参数构建 *gorm.DB：设置命名策略、拒绝裸全表更新、按方言选择驱动，
// SQLite 单连接串行写，其余按连接池参数配置，最后探活。
func Open(opt Options) (*gorm.DB, error) {
	driver := strings.ToLower(strings.TrimSpace(opt.Driver))
	isSQLite := driver == "" || driver == "sqlite"

	gormCfg := &gorm.Config{
		NamingStrategy: schema.NamingStrategy{SingularTable: false},
		// 元数据库里没有任何合法的"全表更新"，一律拒绝 Save/UpdateAll 级别的裸更新。
		AllowGlobalUpdate: false,
		// glebarez/sqlite 在预编译语句上存在兼容问题，仅非 SQLite 开启。
		PrepareStmt: !isSQLite,
		Logger: gormlogger.NewSlogLogger(logx.L(), gormlogger.Config{
			LogLevel:                  parseLogLevel(opt.LogLevel),
			SlowThreshold:             slowQueryThreshold,
			IgnoreRecordNotFoundError: true,
			Colorful:                  false,
		}),
	}

	var dialector gorm.Dialector
	switch driver {
	case "":
		// 引导模式：进程内 SQLite，数据不落盘（等待向导配置真实数据库后重启）。
		dialector = sqlite.Open(":memory:")
	case "sqlite":
		dsn, err := prepareSQLitePath(opt.DSN)
		if err != nil {
			return nil, err
		}
		dialector = sqlite.Open(dsn)
	case "mysql":
		dialector = mysql.Open(opt.DSN)
	case "postgres":
		dialector = postgres.Open(opt.DSN)
	case "sqlserver":
		dialector = sqlserver.Open(opt.DSN)
	default:
		return nil, fmt.Errorf("gormx: 不支持的数据库驱动 %q", opt.Driver)
	}

	db, err := gorm.Open(dialector, gormCfg)
	if err != nil {
		return nil, fmt.Errorf("gormx: 连接数据库(%s)失败: %w", driver, err)
	}

	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("gormx: 获取 database/sql 句柄失败: %w", err)
	}
	if isSQLite {
		// 单连接串行写，规避 SQLite 的 database is locked。
		sqlDB.SetMaxOpenConns(1)
		sqlDB.SetMaxIdleConns(1)
	} else {
		sqlDB.SetMaxOpenConns(opt.MaxOpen)
		sqlDB.SetMaxIdleConns(opt.MaxIdle)
		sqlDB.SetConnMaxLifetime(time.Duration(opt.MaxLifetimeMin) * time.Minute)
	}

	ctx, cancel := context.WithTimeout(context.Background(), pingTimeout)
	defer cancel()
	if err := sqlDB.PingContext(ctx); err != nil {
		return nil, fmt.Errorf("gormx: 数据库探活失败: %w", err)
	}
	return db, nil
}

// Close 释放连接池；db 为 nil 时直接成功，便于 cleanup 无条件调用。
func Close(db *gorm.DB) error {
	if db == nil {
		return nil
	}
	sqlDB, err := db.DB()
	if err != nil {
		return fmt.Errorf("gormx: 获取 database/sql 句柄失败: %w", err)
	}
	if err := sqlDB.Close(); err != nil {
		return fmt.Errorf("gormx: 关闭数据库连接池失败: %w", err)
	}
	return nil
}

// prepareSQLitePath 保证库文件所在目录存在，使空目录也能首次启动成功。
func prepareSQLitePath(dsn string) (string, error) {
	dsn = strings.TrimSpace(dsn)
	if dsn == "" {
		return "", fmt.Errorf("gormx: sqlite 驱动的 dsn 不能为空")
	}
	if strings.Contains(dsn, ":memory:") {
		return dsn, nil
	}

	path := strings.TrimPrefix(dsn, "file:")
	if cut, _, found := strings.Cut(path, "?"); found {
		path = cut
	}
	if dir := filepath.Dir(path); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o750); err != nil {
			return "", fmt.Errorf("gormx: 创建 sqlite 数据目录 %s 失败: %w", dir, err)
		}
	}
	return dsn, nil
}

func parseLogLevel(level string) gormlogger.LogLevel {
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
