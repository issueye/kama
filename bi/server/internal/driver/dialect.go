// Package driver 是"外部数据源"连接的唯一出口（DOC-02 §2.1 约束 5）：
// 动态连接池（manager.go）、方言/DSN（本文件）、SQL 安全网关（guard.go）、取数执行（query.go）。
// service 层不允许直接 gorm.Open 外部库，只能通过本包拿到 *gorm.DB。
package driver

import (
	"context"
	"fmt"
	"net/url"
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

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/logx"
)

// pingTimeout 是建立外部连接后的探活上限；比查询超时短，避免"连不上"卡满一个查询窗口。
const pingTimeout = 10 * time.Second

// TableInfo 是库表枚举的出参（DOC-04 §3.5 tables 接口）。
type TableInfo struct {
	Name    string `json:"name"`
	Schema  string `json:"schema"`
	Comment string `json:"comment"`
}

// defaultPort 返回各方言的缺省端口，数据源未填 port 时使用。
func defaultPort(dsType string) int {
	switch dsType {
	case entity.DSMySQL:
		return 3306
	case entity.DSPostgres:
		return 5432
	case entity.DSSQLServer:
		return 1433
	default:
		return 0
	}
}

// BuildDSN 拼装含明文口令的连接串。**返回值含口令，严禁直接进日志**；
// 需要展示时用 RedactDSN 脱敏。错误信息本身不含 DSN，由 openError 统一加工。
func BuildDSN(ds *entity.BiDataSource, password string) (string, error) {
	if ds == nil {
		return "", fmt.Errorf("driver: 数据源为空")
	}
	switch ds.Type {
	case entity.DSMySQL:
		return buildMySQLDSN(ds, password)
	case entity.DSPostgres:
		return buildPostgresDSN(ds, password)
	case entity.DSSQLServer:
		return buildSQLServerDSN(ds, password)
	case entity.DSSqlite:
		return buildSQLiteDSN(ds)
	default:
		return "", fmt.Errorf("driver: 不支持的数据源类型 %q", ds.Type)
	}
}

func buildMySQLDSN(ds *entity.BiDataSource, password string) (string, error) {
	port := ds.Port
	if port <= 0 {
		port = defaultPort(entity.DSMySQL)
	}
	base := "charset=utf8mb4&parseTime=True&loc=Local"
	if ep := normalizeParams(ds.ExtraParams, '&'); ep != "" {
		base += "&" + ep
	}
	return fmt.Sprintf("%s:%s@tcp(%s:%d)/%s?%s",
		mysqlEscape(ds.Username), mysqlEscape(password), ds.Host, port, ds.DatabaseName, base), nil
}

// mysqlEscape 按 go-sql-driver 规则对非字母数字字节做 %XX 编码，
// 保证口令里的 : / @ % 等分隔符不会破坏 DSN 结构。
func mysqlEscape(s string) string {
	var sb strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 0x80 || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' {
			sb.WriteByte(c)
			continue
		}
		sb.WriteString(fmt.Sprintf("%%%02X", c))
	}
	return sb.String()
}

func buildPostgresDSN(ds *entity.BiDataSource, password string) (string, error) {
	port := ds.Port
	if port <= 0 {
		port = defaultPort(entity.DSPostgres)
	}
	parts := []string{
		"host=" + pgEscape(ds.Host),
		fmt.Sprintf("port=%d", port),
		"user=" + pgEscape(ds.Username),
		"password=" + pgEscape(password),
		"dbname=" + pgEscape(ds.DatabaseName),
		"sslmode=disable",
	}
	if ep := normalizeParams(ds.ExtraParams, ' '); ep != "" {
		parts = append(parts, ep)
	}
	return strings.Join(parts, " "), nil
}

// pgEscape 值里含空白或单引号时用单引号包裹，内部 ' 与 \ 反斜杠转义。
func pgEscape(v string) string {
	if v == "" {
		return "''"
	}
	if !strings.ContainsAny(v, " \t'\\") {
		return v
	}
	r := strings.NewReplacer(`\`, `\\`, `'`, `\'`)
	return "'" + r.Replace(v) + "'"
}

func buildSQLServerDSN(ds *entity.BiDataSource, password string) (string, error) {
	port := ds.Port
	if port <= 0 {
		port = defaultPort(entity.DSSQLServer)
	}
	q := url.Values{}
	q.Set("database", ds.DatabaseName)
	q.Set("encrypt", "disable") // DOC-02 §10：默认关加密保连通，生产应在 extraParams 里覆盖
	for _, kv := range strings.Split(normalizeParams(ds.ExtraParams, '&'), "&") {
		if kv == "" {
			continue
		}
		k, v, _ := strings.Cut(kv, "=")
		q.Set(k, v)
	}
	u := url.URL{
		Scheme:   "sqlserver",
		User:     url.UserPassword(ds.Username, password),
		Host:     fmt.Sprintf("%s:%d", ds.Host, port),
		RawQuery: q.Encode(),
	}
	return u.String(), nil
}

func buildSQLiteDSN(ds *entity.BiDataSource) (string, error) {
	path := strings.TrimSpace(ds.FilePath)
	if path == "" {
		return "", fmt.Errorf("driver: sqlite 数据源缺少 filePath")
	}
	if strings.Contains(path, ":memory:") {
		return path, nil
	}
	// 剥掉已有参数段，只对纯路径建目录。
	cut, _, _ := strings.Cut(path, "?")
	if dir := filepath.Dir(cut); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o750); err != nil {
			return "", fmt.Errorf("driver: 创建 sqlite 目录 %s 失败: %w", dir, err)
		}
	}
	return path, nil
}

// normalizeParams 统一 extraParams 的边界：去掉方言分隔符前导符与首尾空白。
func normalizeParams(ep string, sep byte) string {
	ep = strings.TrimSpace(ep)
	ep = strings.TrimLeft(ep, string(sep)+"?")
	return strings.TrimSpace(ep)
}

// Open 建立一次性外部连接（不进池）：gorm.Open + Ping 双探活，失败映射 B0500，
// 错误文本经口令脱敏并截断到 200 字符（DOC-02 §5.4）。
func Open(ctx context.Context, ds *entity.BiDataSource, password string) (*gorm.DB, error) {
	dsn, err := BuildDSN(ds, password)
	if err != nil {
		return nil, errcode.New(bizcode.B0500, errcode.WithMsg("连接失败: "+err.Error()), errcode.WithCause(err))
	}
	gdb, err := gorm.Open(dialectorFor(ds.Type, dsn), newGormConfig(ds.Type))
	if err != nil {
		return nil, openError(err, password)
	}
	sqlDB, err := gdb.DB()
	if err != nil {
		return nil, openError(err, password)
	}
	sqlDB.SetMaxOpenConns(8)
	sqlDB.SetMaxIdleConns(2)
	sqlDB.SetConnMaxLifetime(30 * time.Minute)

	pctx, cancel := context.WithTimeout(ctx, pingTimeout)
	defer cancel()
	if err := sqlDB.PingContext(pctx); err != nil {
		_ = sqlDB.Close()
		return nil, openError(err, password)
	}
	return gdb, nil
}

func dialectorFor(dsType, dsn string) gorm.Dialector {
	switch dsType {
	case entity.DSMySQL:
		return mysql.Open(dsn)
	case entity.DSPostgres:
		return postgres.Open(dsn)
	case entity.DSSQLServer:
		return sqlserver.Open(dsn)
	default:
		return sqlite.Open(dsn)
	}
}

// newGormConfig：外部库统一 warn 级日志，
// 只记录慢查询与错误，避免把逐条业务 SQL 参数刷进日志（参数值以 ? 占位形式出现）。
func newGormConfig(dsType string) *gorm.Config {
	isSQLite := dsType == entity.DSSqlite
	return &gorm.Config{
		NamingStrategy:    gormNamingStrategy,
		AllowGlobalUpdate: false,
		PrepareStmt:       !isSQLite,
		Logger: gormlogger.NewSlogLogger(logx.L(), gormlogger.Config{
			LogLevel:                  gormlogger.Warn,
			SlowThreshold:             200 * time.Millisecond,
			IgnoreRecordNotFoundError: true,
			Colorful:                  false,
		}),
	}
}

// openError 把驱动原始错误转成面向用户的 B0500：脱口令、截 200 字符。
func openError(err error, password string) *errcode.BizError {
	msg := truncateText(redactText(err.Error(), password), 200)
	return errcode.New(bizcode.B0500, errcode.WithMsg("连接失败: "+msg), errcode.WithCause(err))
}

// redactText 把文本中出现的口令替换为掩码；空口令直接原样返回。
func redactText(s, password string) string {
	if password == "" {
		return s
	}
	s = strings.ReplaceAll(s, password, MaskPassword)
	if esc := mysqlEscape(password); esc != password {
		s = strings.ReplaceAll(s, esc, MaskPassword)
	}
	if u := url.QueryEscape(password); u != password {
		s = strings.ReplaceAll(s, u, MaskPassword)
	}
	return s
}

// RedactDSN 用于日志展示连接串：抹掉 user/password 段。
func RedactDSN(dsType, dsn, password string) string {
	if password != "" {
		dsn = strings.ReplaceAll(dsn, password, MaskPassword)
		dsn = strings.ReplaceAll(dsn, mysqlEscape(password), MaskPassword)
	}
	_ = dsType
	return dsn
}

func truncateText(s string, max int) string {
	s = strings.ReplaceAll(s, "\n", " ")
	if len(s) <= max {
		return s
	}
	return s[:max] + "…"
}

// serverInfoSQL 各方言的版本查询。
func serverInfoSQL(dsType string) string {
	switch dsType {
	case entity.DSMySQL:
		return "SELECT VERSION()"
	case entity.DSPostgres:
		return "SELECT current_setting('server_version')"
	case entity.DSSQLServer:
		return "SELECT CAST(SERVERPROPERTY('ProductVersion') AS NVARCHAR(128))"
	default:
		return "SELECT sqlite_version()"
	}
}

// fetchServerInfo 尽力取版本信息；失败不阻断连接测试主流程。
func fetchServerInfo(ctx context.Context, gdb *gorm.DB, dsType string) string {
	var info string
	rows, err := gdb.WithContext(ctx).Raw(serverInfoSQL(dsType)).Rows()
	if err != nil {
		return ""
	}
	defer func() { _ = rows.Close() }()
	if rows.Next() {
		if err := rows.Scan(&info); err != nil {
			return ""
		}
	}
	return strings.TrimSpace(info)
}

type tableRow struct {
	Name       string `gorm:"column:name"`
	SchemaName string `gorm:"column:schema_name"`
	Comment    string `gorm:"column:comment"`
}

// tablesQuery 各方言的只读库表枚举 SQL 与绑定参数（无参时为 ""）。
func tablesQuery(dsType string) (string, string) {
	switch dsType {
	case entity.DSMySQL:
		return `SELECT table_name AS name, table_schema AS schema_name, table_comment AS comment
FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema = ? ORDER BY table_name`, ""
	case entity.DSPostgres:
		return `SELECT tablename AS name, schemaname AS schema_name, '' AS comment
FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY schemaname, tablename`, ""
	case entity.DSSQLServer:
		return `SELECT t.name AS name, s.name AS schema_name, ISNULL(CAST(ep.value AS NVARCHAR(512)), '') AS comment
FROM sys.tables t JOIN sys.schemas s ON s.schema_id = t.schema_id
LEFT JOIN sys.extended_properties ep ON ep.major_id = t.object_id AND ep.class = 1 AND ep.minor_id = 0
ORDER BY s.name, t.name`, ""
	default:
		return `SELECT name AS name, '' AS schema_name, '' AS comment
FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`, ""
	}
}

// ListTables 列出外部库的表。方言差异全部收敛在这里，service 层不感知。
func ListTables(ctx context.Context, gdb *gorm.DB, ds *entity.BiDataSource) ([]TableInfo, error) {
	sqlText, _ := tablesQuery(ds.Type)
	var arg any
	switch ds.Type {
	case entity.DSMySQL:
		arg = ds.DatabaseName
	case entity.DSPostgres:
		arg = ds.SchemaName
		if arg == "" {
			arg = "public"
		}
	case entity.DSSQLServer:
		arg = ds.SchemaName
	}

	var q *gorm.DB
	if arg != nil {
		q = gdb.WithContext(ctx).Raw(sqlText, arg)
	} else {
		q = gdb.WithContext(ctx).Raw(sqlText)
	}
	var rowsOut []tableRow
	if err := q.Scan(&rowsOut).Error; err != nil {
		return nil, errcode.New(bizcode.B0514,
			errcode.WithMsg("读取库表失败: "+truncateText(redactText(err.Error(), ""), 200)),
			errcode.WithCause(err))
	}
	out := make([]TableInfo, 0, len(rowsOut))
	for _, r := range rowsOut {
		out = append(out, TableInfo{Name: r.Name, Schema: r.SchemaName, Comment: r.Comment})
	}
	return out, nil
}

// Quote 按方言包裹标识符；仅接受字母/数字/下划线，供受控的 order-by 列名使用。
func Quote(dsType, ident string) (string, *errcode.BizError) {
	if ident == "" || !isIdentStart(ident[0]) {
		return "", invalidIdent(ident)
	}
	for i := 0; i < len(ident); i++ {
		c := ident[i]
		if !isIdentStart(c) && !(c >= '0' && c <= '9') {
			return "", invalidIdent(ident)
		}
	}
	if dsType == entity.DSSQLServer {
		return "[" + ident + "]", nil
	}
	return `"` + ident + `"`, nil
}

func isIdentStart(c byte) bool {
	return c == '_' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
}

func invalidIdent(ident string) *errcode.BizError {
	return errcode.New(errcode.A0100, errcode.WithMsg("非法标识符: "+ident))
}
