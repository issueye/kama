package entity_test

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"bi/internal/model/entity"
	"bi/internal/testutil"
	adminentity "kama/backend/pkg/adminserver/model/entity"
)

// biEntities 是 BI 自有的实体清单。框架域（用户/角色/权限/关联/审计/设置/偏好）的
// sys_* 实体已移交 backend/pkg/adminserver/model/entity，不再出现在这里。
//
// 与 testutil.AllModels() 中属于 BI 的那一段是同一份清单；这里刻意独立列出，
// 让「实体能否建表」这一层测试不依赖 testutil 与迁移装配，出问题时无需再往下追。
func biEntities() []any {
	return []any{
		&entity.SysDept{}, &entity.SysDictType{}, &entity.SysDictData{},
		&entity.BiDataSource{}, &entity.BiDataSet{},
		&entity.BiScreen{}, &entity.BiScreenWidget{},
		&entity.BiScreenTemplate{}, &entity.BiWidgetComposite{},
		&entity.BiAsset{}, &entity.BiAnnouncement{},
	}
}

// wantTables 与 biEntities 逐条对应：表名显式写出，改名/漏登记都会现形。
func wantTables() []string {
	return []string{
		"sys_dept", "sys_dict_type", "sys_dict_data",
		"bi_datasource", "bi_dataset",
		"bi_screen", "bi_screen_widget", "bi_screen_template",
		"bi_widget_composite", "bi_asset", "bi_announcement",
	}
}

// frameworkTables 是框架内置域建出的表：BI 的实体清单里不该再出现它们。
func frameworkTables() []string {
	return []string{
		"sys_user", "sys_role", "sys_permission", "sys_user_role", "sys_role_permission",
		"sys_setting", "sys_audit", "sys_user_preference",
	}
}

// openTempDB 在 t.TempDir() 下建独立 SQLite 文件库，单连接避免文件锁竞争。
func openTempDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := filepath.Join(t.TempDir(), "entity_test.db")
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{Logger: logger.Discard})
	if err != nil {
		t.Fatalf("打开临时 SQLite 失败: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("获取 database/sql 句柄失败: %v", err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() {
		if err := sqlDB.Close(); err != nil {
			t.Errorf("关闭临时库失败: %v", err)
		}
	})
	return db
}

func migrate(t *testing.T, db *gorm.DB) {
	t.Helper()
	if err := db.AutoMigrate(biEntities()...); err != nil {
		t.Fatalf("AutoMigrate 失败: %v", err)
	}
}

// tableObjects 返回 sqlite_master 中指定类型的对象名集合。
func tableObjects(t *testing.T, db *gorm.DB, objType string) map[string]bool {
	t.Helper()
	var names []string
	if err := db.Raw("SELECT name FROM sqlite_master WHERE type = ?", objType).Scan(&names).Error; err != nil {
		t.Fatalf("查询 sqlite_master(%s) 失败: %v", objType, err)
	}
	got := make(map[string]bool, len(names))
	for _, n := range names {
		got[n] = true
	}
	return got
}

// indexSQL 取出索引的建表语句原文，用于断言唯一性与复合列。
func indexSQL(t *testing.T, db *gorm.DB, indexName string) string {
	t.Helper()
	var sql string
	err := db.Raw("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?", indexName).Scan(&sql).Error
	if err != nil {
		t.Fatalf("查询索引 %s 失败: %v", indexName, err)
	}
	return sql
}

func TestAutoMigrateCreatesAllTables(t *testing.T) {
	db := openTempDB(t)
	migrate(t, db)

	tables := tableObjects(t, db, "table")
	for _, want := range wantTables() {
		if !tables[want] {
			t.Errorf("缺少表 %s，实际建出 %d 张表", want, len(tables))
		}
	}
	// BI 的实体清单里不该再出现框架域的表：出现即说明 RBAC/设置实体又被声明回了 entity 包。
	for _, gone := range frameworkTables() {
		if tables[gone] {
			t.Errorf("框架域表 %s 不应由 BI 的实体清单建出（已移交 backend/pkg/adminserver）", gone)
		}
	}
	// 断言只针对实体表；SQLite 会因 AUTOINCREMENT 附带建出内部表 sqlite_sequence。
	t.Logf("sqlite_master 表数=%d，实体表清单=%v", len(tables), keys(tables))
}

// TestAllModelsMigratesCleanly 直接跑 testutil 的权威清单（框架域 + BI 域）：
// 两条域的表在同一个库中共存、重复迁移幂等，是模块装配（AutoMigrate(AllModels...)）的前置条件。
func TestAllModelsMigratesCleanly(t *testing.T) {
	db := testutil.OpenSQLite(t) // 内部已 AutoMigrate(AllModels()...)

	tables := tableObjects(t, db, "table")
	for _, want := range append(wantTables(), frameworkTables()...) {
		if !tables[want] {
			t.Errorf("AllModels() 迁移后缺少表 %s", want)
		}
	}

	before := len(tables)
	if err := db.AutoMigrate(testutil.AllModels()...); err != nil {
		t.Fatalf("二次 AutoMigrate(AllModels()) 应幂等，实际报错: %v", err)
	}
	if after := len(tableObjects(t, db, "table")); after != before {
		t.Errorf("二次迁移后表数变化：%d → %d", before, after)
	}

	// 框架账号表（sys_user）的 status 列带 default:1：零值不落列，禁用态会被库默认值改掉。
	// 这条断言是 testutil.FixUser 回写状态的理由，框架接管账号后依然成立。
	admin := &adminentity.SysUser{Username: "quiet", Password: "x", Status: adminentity.StatusDisabled}
	if err := db.Create(admin).Error; err != nil {
		t.Fatalf("创建框架账号失败: %v", err)
	}
	var ub adminentity.SysUser
	if err := db.First(&ub, admin.ID).Error; err != nil {
		t.Fatalf("读回框架账号失败: %v", err)
	}
	if ub.Status != adminentity.StatusEnabled {
		t.Errorf("sys_user.status 的默认值行为已变化：got=%d，testutil.FixUser 的回写逻辑需同步调整", ub.Status)
	}
}

func TestAutoMigrateIsIdempotent(t *testing.T) {
	db := openTempDB(t)
	migrate(t, db)

	before := len(tableObjects(t, db, "table"))
	if err := db.AutoMigrate(biEntities()...); err != nil {
		t.Fatalf("二次 AutoMigrate 应幂等，实际报错: %v", err)
	}
	if after := len(tableObjects(t, db, "table")); after != before {
		t.Errorf("二次迁移后表数变化：%d → %d", before, after)
	}
	if err := db.AutoMigrate(biEntities()...); err != nil {
		t.Fatalf("三次 AutoMigrate 仍应幂等，实际报错: %v", err)
	}
	t.Logf("重复迁移 %d 次无错，表数保持 %d", 2, before)
}

// TestUniqueIndexesOnBiTables 覆盖归属 BI 的唯一索引：
// code（大屏投放标识、字典类型）与 fileName（资源文件名）都不允许复用。
func TestUniqueIndexesOnBiTables(t *testing.T) {
	db := openTempDB(t)
	migrate(t, db)

	indexes := tableObjects(t, db, "index")
	for _, name := range []string{"uk_screen_code", "uk_dict_type_code", "uk_asset_file_name"} {
		if !indexes[name] {
			t.Errorf("缺少唯一索引 %s，实际索引=%v", name, keys(indexes))
			continue
		}
		if stmt := indexSQL(t, db, name); !strings.Contains(strings.ToUpper(stmt), "UNIQUE") {
			t.Errorf("%s 不是唯一索引，DDL=%s", name, stmt)
		}
	}

	// 唯一索引必须真的拦截重复 code。
	first := &entity.BiScreen{Name: "甲", Code: "scr_dup"}
	if err := db.Create(first).Error; err != nil {
		t.Fatalf("写入首张大屏失败: %v", err)
	}
	dup := &entity.BiScreen{Name: "乙", Code: "scr_dup"}
	if err := db.Create(dup).Error; err == nil {
		t.Error("重复 code 被写入，uk_screen_code 未生效")
	}
	t.Logf("重复大屏 code 已按唯一索引拦截：%s", dup.Code)
}

func TestScreenWidgetCompositeIndex(t *testing.T) {
	db := openTempDB(t)
	migrate(t, db)

	indexes := tableObjects(t, db, "index")
	if !indexes["idx_screen_z"] {
		t.Fatalf("bi_screen_widget 缺少复合索引 idx_screen_z，实际索引=%v", keys(indexes))
	}
	if !indexes["idx_screen_id"] {
		t.Error("bi_screen_widget 缺少 idx_screen_id")
	}

	stmt := indexSQL(t, db, "idx_screen_z")
	open := strings.Index(stmt, "(")
	closing := strings.LastIndex(stmt, ")")
	if open < 0 || closing < open {
		t.Fatalf("无法解析复合索引 DDL：%s", stmt)
	}
	columns := strings.NewReplacer("`", "", " ", "", "\n", "", "\t", "").Replace(stmt[open+1 : closing])
	if columns != "screen_id,z" {
		t.Errorf("复合索引应为 (screen_id, z)，实际列清单=%q，DDL=%s", columns, stmt)
	}
	t.Logf("复合索引 DDL=%s", stmt)
}

func TestNameIndexesAndJSONColumns(t *testing.T) {
	db := openTempDB(t)
	migrate(t, db)

	// name 类列只能是普通索引：软删后允许同名重建（DOC-02 §3.3）。
	indexes := tableObjects(t, db, "index")
	for _, name := range []string{"idx_bi_datasource_name", "idx_bi_dataset_name", "idx_bi_screen_name"} {
		if !indexes[name] {
			t.Errorf("缺少普通索引 %s，实际索引=%v", name, keys(indexes))
			continue
		}
		if strings.Contains(strings.ToUpper(indexSQL(t, db, name)), "UNIQUE") {
			t.Errorf("%s 不应是唯一索引，软删除会导致同名无法重建", name)
		}
	}

	// JSONRaw 落 text 列，空值写成 "{}"，可原样读回。
	w := &entity.BiScreenWidget{ScreenID: 1, Type: "bar", Name: "柱", OptionJSON: []byte(`{"series":[1,2]}`)}
	if err := db.Create(w).Error; err != nil {
		t.Fatalf("写入组件失败: %v", err)
	}
	var back entity.BiScreenWidget
	if err := db.First(&back, w.ID).Error; err != nil {
		t.Fatalf("读回组件失败: %v", err)
	}
	if got, want := back.OptionJSON.String(), `{"series":[1,2]}`; got != want {
		t.Errorf("option_json 回读不一致：got=%s want=%s", got, want)
	}
	if !back.DataConfigJSON.IsEmpty() {
		t.Errorf("未设置的 data_config_json 应为空，实际=%q", back.DataConfigJSON.String())
	}
}

// TestColumnDefaultsAppliedByDB 验证带 default 标签的列在库层兜底：
// service 只填必要字段也能拿到 1920x1080 / scale / dark / draft 的初始画布。
func TestColumnDefaultsAppliedByDB(t *testing.T) {
	db := openTempDB(t)
	migrate(t, db)

	s := &entity.BiScreen{Name: "销售总览", Code: "scr_1"}
	if err := db.Create(s).Error; err != nil {
		t.Fatalf("创建大屏失败: %v", err)
	}
	var back entity.BiScreen
	if err := db.First(&back, s.ID).Error; err != nil {
		t.Fatalf("读回大屏失败: %v", err)
	}
	if back.Width != 1920 || back.Height != 1080 {
		t.Errorf("画布默认值未生效：%dx%d", back.Width, back.Height)
	}
	if back.FitMode != entity.FitScale || back.Theme != entity.ScreenThemeDark {
		t.Errorf("fit_mode/theme 默认值未生效：%q/%q", back.FitMode, back.Theme)
	}
	if back.Status != entity.ScreenDraft {
		t.Errorf("status 默认值未生效：%q，应为 %q", back.Status, entity.ScreenDraft)
	}

	// 零值不落列：BI 业务表的 status 传 0（禁用）时 GORM 直接省略该列，库默认值 1 生效。
	// 结论：创建接口/种子要落"禁用态"必须再发一次 Update（各 service 已各自封装这个回写）。
	dept := &entity.SysDept{Name: "禁用部门", Status: entity.StatusDisabled}
	if err := db.Create(dept).Error; err != nil {
		t.Fatalf("创建部门失败: %v", err)
	}
	var db2 entity.SysDept
	if err := db.First(&db2, dept.ID).Error; err != nil {
		t.Fatalf("读回部门失败: %v", err)
	}
	if db2.Status != entity.StatusEnabled {
		t.Errorf("sys_dept.status 的零值落库行为已变化：got=%d，用例需同步调整", db2.Status)
	}
}

func keys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}
