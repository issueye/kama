package dbcfg

import (
	"strings"
	"testing"
)

// TestFormDSN 覆盖四方言的 DSN 组装与基础校验。
func TestFormDSN(t *testing.T) {
	cases := []struct {
		name   string
		form   Form
		expect string // 期望 DSN 前缀；空表示只校验 err 非 nil
		hasErr bool
	}{
		{
			name:   "sqlite 直传路径",
			form:   Form{Driver: "sqlite", Path: "data/llm.db"},
			expect: "data/llm.db",
		},
		{
			name:   "sqlite 缺路径",
			form:   Form{Driver: "sqlite"},
			hasErr: true,
		},
		{
			name:   "mysql 默认端口",
			form:   Form{Driver: "mysql", Host: "127.0.0.1", Database: "llm", Username: "root", Password: "p@ss"},
			expect: "root:p@ss@tcp(127.0.0.1:3306)/llm",
		},
		{
			name:   "postgres 缺库名",
			form:   Form{Driver: "postgres", Host: "127.0.0.1", Username: "llm"},
			hasErr: true,
		},
		{
			name:   "sqlserver 显式端口",
			form:   Form{Driver: "sqlserver", Host: "10.0.0.9", Port: 14330, Database: "llm", Username: "sa", Password: "p"},
			expect: "sqlserver://sa:p@10.0.0.9:14330?database=llm",
		},
		{
			name:   "未知驱动",
			form:   Form{Driver: "oracle"},
			hasErr: true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			dsn, err := tc.form.DSN()
			if tc.hasErr {
				if err == nil {
					t.Fatalf("应报错，实际 DSN=%q", dsn)
				}
				return
			}
			if err != nil {
				t.Fatalf("不应报错: %v", err)
			}
			if !strings.HasPrefix(dsn, tc.expect) {
				t.Fatalf("DSN 应以 %q 开头，实际 %q", tc.expect, dsn)
			}
		})
	}
}

// TestFormDisplayHidesPassword 钉住「展示串不含口令」这条安全约定：
// 迁移结果与审计都要落 display，一旦带上口令就是事故。
func TestFormDisplayHidesPassword(t *testing.T) {
	secret := "Sup3r-Secret-Pwd"
	for _, form := range []Form{
		{Driver: "mysql", Host: "10.0.0.9", Database: "llm", Username: "root", Password: secret},
		{Driver: "postgres", Host: "10.0.0.9", Database: "llm", Username: "root", Password: secret},
		{Driver: "sqlserver", Host: "10.0.0.9", Database: "llm", Username: "sa", Password: secret},
		{Driver: "sqlite", Path: "data/llm.db"},
	} {
		display := form.Display()
		if strings.Contains(display, secret) {
			t.Fatalf("%s 的展示串泄漏了口令: %q", form.Driver, display)
		}
		if display == "" {
			t.Fatalf("%s 的展示串不应为空", form.Driver)
		}
	}
}

// TestOpenUnsupportedDriver 未知驱动应直接报错，而不是返回半成品连接。
func TestOpenUnsupportedDriver(t *testing.T) {
	db, err := Open("oracle", "whatever")
	if err == nil {
		_ = db
		t.Fatal("未知驱动应报错")
	}
}

// TestOpenSQLiteMemory 内存库可打开并可执行语句（Open 的冒烟验证）。
func TestOpenSQLiteMemory(t *testing.T) {
	db, err := Open("sqlite", ":memory:")
	if err != nil {
		t.Fatalf("打开内存库失败: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("取连接句柄失败: %v", err)
	}
	defer func() { _ = sqlDB.Close() }()

	if err := db.Exec("CREATE TABLE smoke (id INTEGER PRIMARY KEY, name TEXT)").Error; err != nil {
		t.Fatalf("建表失败: %v", err)
	}
	if err := db.Exec("INSERT INTO smoke (id, name) VALUES (?, ?)", 1, "ok").Error; err != nil {
		t.Fatalf("插入失败: %v", err)
	}
	var name string
	if err := db.Raw("SELECT name FROM smoke WHERE id = ?", 1).Scan(&name).Error; err != nil {
		t.Fatalf("查询失败: %v", err)
	}
	if name != "ok" {
		t.Fatalf("查询结果不符: %q", name)
	}
}
