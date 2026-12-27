// Package dbcfg 提供初始化向导所需的数据库配置处理：表单化参数 → DSN、连接测试。
// 与 gormx 共用同一组方言驱动，保证"向导测试通过"与"启动真正连上"语义一致。
package dbcfg

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/driver/sqlserver"
	"gorm.io/gorm"
)

// SupportedDrivers 是向导支持的数据库驱动。
var SupportedDrivers = []string{"sqlite", "mysql", "postgres", "sqlserver"}

// Form 是初始化向导的数据库配置表单（结构化，不直接用裸 DSN）。
type Form struct {
	Driver   string `json:"driver"`
	Path     string `json:"path"` // sqlite 文件路径
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Database string `json:"database"`
	Username string `json:"username"`
	Password string `json:"password"`
}

// DSN 把表单拼成各方言 DSN 并做基础校验。
func (f Form) DSN() (string, error) {
	driver := strings.ToLower(strings.TrimSpace(f.Driver))
	switch driver {
	case "sqlite":
		p := strings.TrimSpace(f.Path)
		if p == "" {
			return "", fmt.Errorf("请填写数据库文件路径")
		}
		return p, nil
	case "mysql", "postgres", "sqlserver":
		host := strings.TrimSpace(f.Host)
		if host == "" {
			return "", fmt.Errorf("请填写数据库主机地址")
		}
		db := strings.TrimSpace(f.Database)
		if db == "" {
			return "", fmt.Errorf("请填写数据库名称")
		}
		user := strings.TrimSpace(f.Username)
		if user == "" {
			return "", fmt.Errorf("请填写数据库用户名")
		}
		port := f.Port
		if port <= 0 {
			port = DefaultPort(driver)
		}
		switch driver {
		case "mysql":
			return fmt.Sprintf("%s:%s@tcp(%s:%d)/%s?charset=utf8mb4&parseTime=True&loc=Local",
				user, f.Password, host, port, db), nil
		case "postgres":
			return fmt.Sprintf("host=%s port=%d user=%s password=%s dbname=%s sslmode=disable TimeZone=Asia/Shanghai",
				host, port, user, f.Password, db), nil
		default: // sqlserver
			return fmt.Sprintf("sqlserver://%s:%s@%s:%d?database=%s", user, f.Password, host, port, db), nil
		}
	default:
		return "", fmt.Errorf("不支持的数据库驱动 %q（仅支持 sqlite|mysql|postgres|sqlserver）", f.Driver)
	}
}

// Display 返回用于界面展示的脱敏描述（不含口令）。
func (f Form) Display() string {
	driver := strings.ToLower(strings.TrimSpace(f.Driver))
	switch driver {
	case "sqlite":
		return "SQLite · " + strings.TrimSpace(f.Path)
	case "mysql", "postgres", "sqlserver":
		port := f.Port
		if port <= 0 {
			port = DefaultPort(driver)
		}
		return strings.ToUpper(driver) + " · " + strings.TrimSpace(f.Host) + ":" +
			strconv.Itoa(port) + "/" + strings.TrimSpace(f.Database)
	default:
		return f.Driver
	}
}

// DefaultPort 是各非 sqlite 驱动的默认端口。
func DefaultPort(driver string) int {
	switch strings.ToLower(strings.TrimSpace(driver)) {
	case "mysql":
		return 3306
	case "postgres":
		return 5432
	case "sqlserver":
		return 1433
	}
	return 0
}

// Open 按驱动与 DSN 打开连接（一次性用途：连接测试、跨库迁移等），调用方负责关闭。
// 与启动路径共用同一组方言映射，保证「这里能连上」与「启动能连上」语义一致。
func Open(driver, dsn string) (*gorm.DB, error) {
	dialector, err := open(driver, dsn)
	if err != nil {
		return nil, err
	}
	db, err := gorm.Open(dialector, &gorm.Config{})
	if err != nil {
		return nil, fmt.Errorf("连接失败: %w", err)
	}
	return db, nil
}

// Ping 按驱动打开连接并探活，返回耗时。
func Ping(driver, dsn string) (time.Duration, error) {
	db, err := Open(driver, dsn)
	if err != nil {
		return 0, err
	}
	sqlDB, err := db.DB()
	if err != nil {
		return 0, fmt.Errorf("获取连接句柄失败: %w", err)
	}
	defer sqlDB.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	start := time.Now()
	if err := sqlDB.PingContext(ctx); err != nil {
		return 0, fmt.Errorf("连接失败: %w", err)
	}
	return time.Since(start).Round(time.Millisecond), nil
}

// open 按驱动名映射 GORM Dialector；sqlite 保证库文件目录存在。
func open(driver, dsn string) (gorm.Dialector, error) {
	switch strings.ToLower(strings.TrimSpace(driver)) {
	case "sqlite":
		if err := ensureSQLiteDir(dsn); err != nil {
			return nil, err
		}
		return sqlite.Open(dsn), nil
	case "mysql":
		return mysql.Open(dsn), nil
	case "postgres":
		return postgres.Open(dsn), nil
	case "sqlserver":
		return sqlserver.Open(dsn), nil
	default:
		return nil, fmt.Errorf("不支持的数据库驱动 %q", driver)
	}
}

// ensureSQLiteDir 保证 sqlite 文件路径的父目录存在（内存库跳过）。
func ensureSQLiteDir(dsn string) error {
	if strings.Contains(dsn, ":memory:") || strings.Contains(dsn, "file::memory") {
		return nil
	}
	path := strings.TrimPrefix(dsn, "file:")
	if cut, _, found := strings.Cut(path, "?"); found {
		path = cut
	}
	if dir := filepath.Dir(path); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o750); err != nil {
			return fmt.Errorf("创建数据库目录失败: %w", err)
		}
	}
	return nil
}
