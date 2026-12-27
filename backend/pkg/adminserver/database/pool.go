package database

import (
	"database/sql"
	"time"

	"kama/backend/pkg/adminserver/config"
)

// ConfigurePool 根据数据库类型与配置自适应配置 database/sql 连接池参数。
// 针对 SQLite 严格单写（MaxOpenConns=1），彻底规避 "database is locked" 异常。
func ConfigurePool(sqlDB *sql.DB, dbCfg config.Database, isSQLite bool) {
	if isSQLite {
		sqlDB.SetMaxOpenConns(1)
		sqlDB.SetMaxIdleConns(1)
		return
	}

	maxOpen := dbCfg.MaxOpen
	if maxOpen <= 0 {
		maxOpen = 20
	}
	maxIdle := dbCfg.MaxIdle
	if maxIdle <= 0 {
		maxIdle = 5
	}
	maxLifetime := dbCfg.MaxLifetimeMin
	if maxLifetime <= 0 {
		maxLifetime = 60
	}

	sqlDB.SetMaxOpenConns(maxOpen)
	sqlDB.SetMaxIdleConns(maxIdle)
	sqlDB.SetConnMaxLifetime(time.Duration(maxLifetime) * time.Minute)
}
