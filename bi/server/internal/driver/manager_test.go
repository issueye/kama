package driver

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"

	"bi/internal/config"
	"bi/internal/model/entity"
	"kama/backend/pkg/errcode"
)

func testSQLiteDS(t *testing.T) *entity.BiDataSource {
	t.Helper()
	ds := &entity.BiDataSource{Type: entity.DSSqlite, FilePath: filepath.Join(t.TempDir(), "biz.db"), Status: entity.StatusEnabled}
	ds.ID = 7
	return ds
}

func prepareBizDB(t *testing.T, path string) {
	t.Helper()
	gdb, err := openPlainSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	defer closeSQLDB(gdb)
	if err := gdb.Exec("CREATE TABLE sales (month TEXT, amount REAL, year INTEGER)").Error; err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 12; i++ {
		if err := gdb.Exec("INSERT INTO sales VALUES (?, ?, ?)",
			fmt.Sprintf("2026-%02d", i), float64(i)*100, 2026).Error; err != nil {
			t.Fatal(err)
		}
	}
}

func TestBuildDSNMysqlAndRedact(t *testing.T) {
	ds := &entity.BiDataSource{Type: entity.DSMySQL, Host: "127.0.0.1", Port: 3306,
		Username: "root", DatabaseName: "demo", ExtraParams: "timeout=5s"}
	dsn, err := BuildDSN(ds, "p@ss:w/rd")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(dsn, "tcp(127.0.0.1:3306)/demo") || !strings.Contains(dsn, "charset=utf8mb4") {
		t.Fatalf("mysql DSN 结构不对: %s", dsn)
	}
	if !strings.Contains(dsn, "timeout=5s") {
		t.Fatalf("extraParams 未拼接: %s", dsn)
	}
	if strings.Contains(RedactDSN(ds.Type, dsn, "p@ss:w/rd"), "p@ss:w/rd") {
		t.Fatal("RedactDSN 未脱敏明文口令")
	}
	if strings.Contains(RedactDSN(ds.Type, dsn, "p@ss:w/rd"), mysqlEscape("p@ss:w/rd")) {
		t.Fatal("RedactDSN 未脱敏转义后的口令")
	}
}

func TestBuildDSNOthers(t *testing.T) {
	pg, err := BuildDSN(&entity.BiDataSource{Type: entity.DSPostgres, Host: "h", Username: "u", DatabaseName: "db", ExtraParams: "connect_timeout=3"}, "se cret")
	if err != nil || !strings.Contains(pg, "host=h") || !strings.Contains(pg, "port=5432") || !strings.Contains(pg, "sslmode=disable") || !strings.Contains(pg, "connect_timeout=3") {
		t.Fatalf("postgres DSN: %q err=%v", pg, err)
	}
	if !strings.Contains(pg, "'se cret'") || strings.Contains(pg, "password=se cret") {
		t.Fatalf("含空格口令必须加引号: %s", pg)
	}
	ss, err := BuildDSN(&entity.BiDataSource{Type: entity.DSSQLServer, Host: "h", Port: 1433, Username: "sa", DatabaseName: "db"}, "p@ss")
	if err != nil || !strings.HasPrefix(ss, "sqlserver://sa:") || !strings.Contains(ss, "database=db") || !strings.Contains(ss, "encrypt=disable") {
		t.Fatalf("sqlserver DSN: %q err=%v", ss, err)
	}
	if strings.Contains(ss, "p@ss") {
		t.Fatalf("sqlserver DSN 口令应 URL 转义: %s", ss)
	}
	if _, err := BuildDSN(&entity.BiDataSource{Type: "oracle"}, ""); err == nil {
		t.Fatal("未知类型应报错")
	}
}

func TestSignatureChanges(t *testing.T) {
	base := &entity.BiDataSource{Type: entity.DSMySQL, Host: "h1", Port: 3306, Username: "u", DatabaseName: "d", FilePath: "", ExtraParams: ""}
	s0 := Signature(base)
	if Signature(base) != s0 {
		t.Fatal("签名应稳定")
	}
	diff := []*entity.BiDataSource{
		cloneWith(base, func(x *entity.BiDataSource) { x.PasswordCipher = "abc" }),
		cloneWith(base, func(x *entity.BiDataSource) { x.Host = "h2" }),
		cloneWith(base, func(x *entity.BiDataSource) { x.Port = 3307 }),
		cloneWith(base, func(x *entity.BiDataSource) { x.Type = entity.DSPostgres }),
		cloneWith(base, func(x *entity.BiDataSource) { x.ExtraParams = "a=b" }),
		cloneWith(base, func(x *entity.BiDataSource) { x.FilePath = "x.db" }),
		cloneWith(base, func(x *entity.BiDataSource) { x.Username = "u2" }),
		cloneWith(base, func(x *entity.BiDataSource) { x.DatabaseName = "d2" }),
	}
	for i, d := range diff {
		if Signature(d) == s0 {
			t.Fatalf("第 %d 项配置变化未反映到签名", i)
		}
	}
}

func cloneWith(ds *entity.BiDataSource, f func(*entity.BiDataSource)) *entity.BiDataSource {
	cp := *ds
	f(&cp)
	return &cp
}

func TestManagerDBCachingAndRebuild(t *testing.T) {
	dir := t.TempDir()
	ds := &entity.BiDataSource{Type: entity.DSSqlite, FilePath: filepath.Join(dir, "biz.db"), Status: entity.StatusEnabled}
	ds.ID = 7
	m := NewManager(config.Default())
	defer m.CloseAll()
	ctx := context.Background()

	db1, err := m.DB(ctx, ds, "")
	if err != nil {
		t.Fatal(err)
	}
	db2, err := m.DB(ctx, ds, "")
	if err != nil {
		t.Fatal(err)
	}
	if db1 != db2 {
		t.Fatal("同签名应复用同一连接")
	}
	if m.Len() != 1 {
		t.Fatalf("池内应为 1, 实际 %d", m.Len())
	}

	ds.PasswordCipher = "changed-cipher" // 模拟改密：签名失效
	db3, err := m.DB(ctx, ds, "")
	if err != nil {
		t.Fatal(err)
	}
	if db3 == db1 {
		t.Fatal("签名变化后应重建连接")
	}
	if m.Len() != 1 {
		t.Fatalf("旧连接应被剔除, 池内 %d", m.Len())
	}

	m.Close(ds.ID) // 按 ID 主动失效
	if m.Len() != 0 {
		t.Fatal("Close 后池应为空")
	}
}

func TestManagerIdleJanitorWithFakeClock(t *testing.T) {
	dir := t.TempDir()
	ds := &entity.BiDataSource{Type: entity.DSSqlite, FilePath: filepath.Join(dir, "biz.db")}
	ds.ID = 9
	cfg := config.Default()
	cfg.Query.PoolIdleMin = 5
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	cur := base
	m := NewManager(cfg, WithClock(func() time.Time { return cur }))
	defer m.CloseAll()

	if _, err := m.DB(context.Background(), ds, ""); err != nil {
		t.Fatal(err)
	}
	cur = base.Add(4 * time.Minute)
	m.collectIdle()
	if m.Len() != 1 {
		t.Fatal("未达空闲阈值不得回收")
	}
	cur = base.Add(6 * time.Minute)
	m.collectIdle()
	if m.Len() != 0 {
		t.Fatal("超过 poolIdleMin 的空闲连接应被回收")
	}
}

func TestManagerB0500RedactsPassword(t *testing.T) {
	m := NewManager(config.Default())
	defer m.CloseAll()
	ds := &entity.BiDataSource{Type: entity.DSMySQL, Host: "127.0.0.1", Port: 1,
		Username: "root", DatabaseName: "x"}
	ds.ID = 11
	_, err := m.DB(context.Background(), ds, "Sup3rSecretPW")
	if err == nil {
		t.Fatal("连不上的 mysql 应报错")
	}
	var e *errcode.BizError
	if !errors.As(err, &e) || e.Code.Code != "B0500" {
		t.Fatalf("应映射 B0500, 实际 %v", err)
	}
	if strings.Contains(e.Error(), "Sup3rSecretPW") || strings.Contains(e.Error(), mysqlEscape("Sup3rSecretPW")) {
		t.Fatalf("错误文本泄漏口令: %v", e.Error())
	}
}

func TestManagerTestConnectionSQLite(t *testing.T) {
	dir := t.TempDir()
	ds := &entity.BiDataSource{Type: entity.DSSqlite, FilePath: filepath.Join(dir, "biz.db")}
	m := NewManager(config.Default())
	defer m.CloseAll()

	ms, info, err := m.TestConnection(context.Background(), ds, "")
	if err != nil {
		t.Fatalf("sqlite 临时连接应成功: %v", err)
	}
	if ms < 0 || info == "" || !strings.Contains(info, ".") {
		t.Fatalf("TestConnection 返回 ms=%d info=%q", ms, info)
	}
}

func TestManagerQuerySQLite(t *testing.T) {
	ds := testSQLiteDS(t)
	prepareBizDB(t, ds.FilePath)
	m := NewManager(config.Default())
	defer m.CloseAll()

	res, err := m.Query(context.Background(), ds, "", "SELECT month, amount FROM sales WHERE year = ? ORDER BY month", []any{2026}, 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Columns) != 2 || res.Columns[0].Name != "month" || res.Columns[0].DataType != "STRING" || res.Columns[1].DataType != "NUMBER" {
		t.Fatalf("列元信息不对: %#v", res.Columns)
	}
	if !res.Truncated || len(res.Rows) != 5 || res.Total != 5 {
		t.Fatalf("应截断到 5 行: truncated=%v rows=%d", res.Truncated, len(res.Rows))
	}
	if res.ElapsedMs < 0 {
		t.Fatal("耗时应非负")
	}
	// 全量：不截断
	res2, err := m.Query(context.Background(), ds, "", "SELECT COUNT(*) AS n FROM sales", nil, 10)
	if err != nil {
		t.Fatal(err)
	}
	if res2.Truncated || len(res2.Rows) != 1 {
		t.Fatalf("单行聚合不应截断: %#v", res2.Rows)
	}

	_, err = m.Query(context.Background(), ds, "", "SELECT * FROM no_such_table_xyz", nil, 10)
	if code := bizCode(t, err); code != "B0514" {
		t.Fatalf("执行失败应映射 B0514, got %q (%v)", code, err)
	}
}

func TestExecuteMapsCanceledContextToB0513(t *testing.T) {
	ds := testSQLiteDS(t)
	prepareBizDB(t, ds.FilePath)
	m := NewManager(config.Default())
	defer m.CloseAll()
	gdb, err := m.DB(context.Background(), ds, "")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err = Execute(ctx, gdb, "SELECT 1", nil, 10)
	if code := bizCode(t, err); code != "B0513" {
		t.Fatalf("取消/超时上下文应映射 B0513, got %q (%v)", code, err)
	}
}

func TestAnalyzeColumns(t *testing.T) {
	ds := testSQLiteDS(t)
	prepareBizDB(t, ds.FilePath)
	m := NewManager(config.Default())
	defer m.CloseAll()

	cols, err := m.AnalyzeColumns(context.Background(), ds, "", "SELECT month, amount FROM sales WHERE year = ?", []any{2026})
	if err != nil {
		t.Fatal(err)
	}
	if len(cols) != 2 || cols[0].Name != "month" || cols[1].DataType != "NUMBER" {
		t.Fatalf("字段推断不对: %#v", cols)
	}
}

func TestListTablesSQLite(t *testing.T) {
	ds := testSQLiteDS(t)
	prepareBizDB(t, ds.FilePath)
	m := NewManager(config.Default())
	defer m.CloseAll()

	tables, err := m.Tables(context.Background(), ds, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(tables) != 1 || tables[0].Name != "sales" {
		t.Fatalf("tables = %#v", tables)
	}
}

func TestDuplicateColumnNamesDedup(t *testing.T) {
	ds := testSQLiteDS(t)
	prepareBizDB(t, ds.FilePath)
	m := NewManager(config.Default())
	defer m.CloseAll()
	res, err := m.Query(context.Background(), ds, "", "SELECT month, month FROM sales LIMIT 1", nil, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Columns) != 2 || res.Columns[0].Name != "month" || res.Columns[1].Name != "month_2" {
		t.Fatalf("重复列名去重不对: %#v", res.Columns)
	}
	if _, ok := res.Rows[0]["month_2"]; !ok {
		t.Fatalf("rows 缺少去重键: %#v", res.Rows[0])
	}
}

// openPlainSQLite 测试专用：不经 Manager 直连 sqlite 造数。
func openPlainSQLite(path string) (*gorm.DB, error) {
	return gorm.Open(sqlite.Open(path), &gorm.Config{
		Logger: gormlogger.Default.LogMode(gormlogger.Silent),
	})
}
