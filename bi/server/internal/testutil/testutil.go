// Package testutil 提供集成测试的低层设施：临时元数据库与最小造数助手。
//
// 这里刻意不依赖 internal/modules 与框架内核——仓储层/服务层的包内测试要引用本包，
// 一旦本包反向依赖它们就会形成 import cycle。需要「完整应用（含路由与鉴权）」的用例
// 请改用 internal/apptest。
package testutil

import (
	"path/filepath"
	"slices"
	"testing"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"

	"bi/internal/model/entity"
	adminentity "kama/backend/pkg/adminserver/model/entity"
)

// AllModels 返回全部受管实体：框架内置域（用户/角色/权限/审计/设置/偏好）与 BI 业务域。
// 顺序即建表顺序；与各模块 Models() 声明的一致性由 apptest 的一致性断言守住。
func AllModels() []any {
	return []any{
		// 框架内置域（sys_*）
		&adminentity.SysUser{}, &adminentity.SysRole{}, &adminentity.SysPermission{},
		&adminentity.SysUserRole{}, &adminentity.SysRolePermission{},
		&adminentity.SysSetting{}, &adminentity.SysAudit{}, &adminentity.SysUserPreference{},
		// BI 业务域
		&entity.SysDept{}, &entity.SysDictType{}, &entity.SysDictData{},
		&entity.BiDataSource{}, &entity.BiDataSet{},
		&entity.BiScreen{}, &entity.BiScreenWidget{},
		&entity.BiScreenTemplate{}, &entity.BiWidgetComposite{},
		&entity.BiAsset{}, &entity.BiAnnouncement{},
	}
}

// OpenSQLite 在 t.TempDir() 下建一个独立的 SQLite 元数据库并迁移全部受管实体，
// 用例结束时关闭连接池（库文件随临时目录清理）。
func OpenSQLite(t *testing.T) *gorm.DB {
	t.Helper()

	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "meta.db")), &gorm.Config{
		Logger: gormlogger.Default.LogMode(gormlogger.Silent),
	})
	if err != nil {
		t.Fatalf("testutil: 打开临时 SQLite 失败: %v", err)
	}
	if err := db.AutoMigrate(AllModels()...); err != nil {
		t.Fatalf("testutil: 临时库迁移失败: %v", err)
	}

	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("testutil: 获取 database/sql 句柄失败: %v", err)
	}
	sqlDB.SetMaxOpenConns(1) // 单文件库，收敛并发写锁
	t.Cleanup(func() {
		if err := sqlDB.Close(); err != nil {
			t.Errorf("testutil: 关闭临时库失败: %v", err)
		}
	})
	return db
}

// Tables 列出库中实际存在的表名，供迁移与仓库层测试断言建表结果。
func Tables(t *testing.T, db *gorm.DB) []string {
	t.Helper()

	names, err := db.Migrator().GetTables()
	if err != nil {
		t.Fatalf("testutil: 读取表清单失败: %v", err)
	}
	slices.Sort(names)
	return names
}

// FixUser 造一个账号并返回落库后的实体（含自增 ID）。
// username 需自行保证唯一（uk_user_username，且软删不释放）；hash 由调用方提供 bcrypt 摘要，本函数不碰口令。
func FixUser(t *testing.T, db *gorm.DB, username, hash string, status int) *adminentity.SysUser {
	t.Helper()

	if db == nil {
		t.Fatalf("testutil: FixUser 需要非空 db")
	}
	u := &adminentity.SysUser{Username: username, Password: hash, Nickname: username, Status: status}
	if err := db.Create(u).Error; err != nil {
		t.Fatalf("testutil: 造用户 %s 失败: %v", username, err)
	}
	// status 带 default:1，GORM 对"有库默认值的字段"在零值时不落列，禁用态会被默认值改成启用；
	// 这里显式回写一次，保证造数结果与入参一致。
	if u.Status != status {
		if err := db.Model(u).UpdateColumn("status", status).Error; err != nil {
			t.Fatalf("testutil: 回写用户 %s 状态失败: %v", username, err)
		}
		u.Status = status
	}
	var back adminentity.SysUser
	if err := db.First(&back, u.ID).Error; err != nil {
		t.Fatalf("testutil: 读回用户 %s 失败: %v", username, err)
	}
	return &back
}
