package driver

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"kama/backend/pkg/errcode"
)

// Column 是结果列元数据（DOC-04 §4.2 columns）。DataType 为归一化类型：
// STRING / NUMBER / BOOL / TIME / BYTES。
type Column struct {
	Name     string `json:"name"`
	Label    string `json:"label,omitempty"`
	DataType string `json:"dataType"`
}

// QueryResult 是全服务唯一的取数结果结构，字段与 JSON 键严格照 DOC-04 §4.2。
type QueryResult struct {
	DatasetID   int64            `json:"datasetId"`
	Columns     []Column         `json:"columns"`
	Rows        []map[string]any `json:"rows"`
	Total       int64            `json:"total"`
	Truncated   bool             `json:"truncated"`
	ElapsedMs   int64            `json:"elapsedMs"`
	RefreshedAt time.Time        `json:"refreshedAt"`
	FromCache   bool             `json:"fromCache"`
}

// maxSafeInt 超出该整数的值以字符串下发，避免 JS 精度丢失（DOC-04 §4.2 / DOC-02 §10）。
const maxSafeInt = int64(1)<<53 - 1

// Manager.Query：取池化连接 + 超时控制 + 执行，一步到位。
// sqlText 必须是 Guard 通过、BindParams 绑定后的语句；args 只进占位符绑定。
func (m *Manager) Query(ctx context.Context, ds *entity.BiDataSource, password, sqlText string, args []any, limit int) (*QueryResult, error) {
	gdb, err := m.DB(ctx, ds, password)
	if err != nil {
		return nil, err
	}
	ctx2, cancel := m.withTimeout(ctx)
	defer cancel()
	return Execute(ctx2, gdb, sqlText, args, limit)
}

// Execute 在给定连接上执行只读语句并手工扫描结果（DOC-02 §10：不映射实体，逐列转 JSON 安全值）。
// 行数上限通过"读满 limit 即停、再探一行"判定 Truncated，与方言无关；超时/执行错误映射 B0513/B0514。
func Execute(ctx context.Context, gdb *gorm.DB, sqlText string, args []any, limit int) (*QueryResult, error) {
	if limit <= 0 {
		limit = 1000
	}
	t0 := time.Now()

	rows, err := gdb.WithContext(ctx).Raw(sqlText, args...).Rows()
	if err != nil {
		return nil, MapQueryError(err)
	}
	defer func() { _ = rows.Close() }()

	cols, err := resultColumns(rows)
	if err != nil {
		return nil, MapQueryError(err)
	}

	out := &QueryResult{Columns: cols, Rows: make([]map[string]any, 0, 64)}
	for rows.Next() {
		if len(out.Rows) >= limit {
			out.Truncated = true
			break
		}
		m, serr := scanRow(rows, cols)
		if serr != nil {
			return nil, MapQueryError(serr)
		}
		out.Rows = append(out.Rows, m)
	}
	if err := rows.Err(); err != nil {
		return nil, MapQueryError(err)
	}
	out.Total = int64(len(out.Rows))
	out.ElapsedMs = time.Since(t0).Milliseconds()
	return out, nil
}

func scanRow(rows *sql.Rows, cols []Column) (map[string]any, error) {
	vals := make([]any, len(cols))
	ptrs := make([]any, len(cols))
	for i := range vals {
		ptrs[i] = &vals[i]
	}
	if err := rows.Scan(ptrs...); err != nil {
		return nil, err
	}
	m := make(map[string]any, len(cols))
	for i, c := range cols {
		m[c.Name] = normalizeValue(vals[i], c.DataType)
	}
	return m, nil
}

// resultColumns 从游标提取列名与归一化类型；重复列名按 name_2 形式去重（DOC-04 §4.2）。
func resultColumns(rows *sql.Rows) ([]Column, error) {
	names, err := rows.Columns()
	if err != nil {
		return nil, err
	}
	types, err := rows.ColumnTypes()
	if err != nil {
		types = nil
	}
	seen := map[string]int{}
	cols := make([]Column, 0, len(names))
	for i, n := range names {
		dbType := ""
		if types != nil && i < len(types) {
			dbType = strings.ToUpper(types[i].DatabaseTypeName())
		}
		name := n
		if c := seen[n]; c > 0 {
			name = n + "_" + strconv.Itoa(c+1)
		}
		seen[n]++
		cols = append(cols, Column{Name: name, Label: n, DataType: normalizeDataType(dbType)})
	}
	return cols, nil
}

// normalizeDataType 按数据库类型名归类；未知一律 STRING，保证前端渲染不炸。
func normalizeDataType(dbType string) string {
	u := strings.ToUpper(dbType)
	switch {
	case u == "":
		return "STRING"
	case containsAny(u, "TIMESTAMP", "DATETIME", "DATE", "TIME", "YEAR"):
		return "TIME"
	case containsAny(u, "BLOB", "BINARY", "VARBINARY", "BYTEA", "IMAGE"):
		return "BYTES"
	case u == "BOOL" || u == "BOOLEAN" || u == "BIT":
		return "BOOL"
	case containsAny(u, "INT", "NUM", "DEC", "FLOAT", "DOUBLE", "REAL", "MONEY", "SERIAL"):
		return "NUMBER"
	default:
		return "STRING"
	}
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}

// normalizeValue 把 driver 返回值转成 JSON 安全形态：
// []byte→string、超大整数→string、time.Time→UTC（序列化即 RFC3339）、NULL→nil（键保留）。
func normalizeValue(v any, dataType string) any {
	switch t := v.(type) {
	case nil:
		return nil
	case []byte:
		if dataType == "BYTES" {
			return string(t) // []byte 经 encoding/json 自动 base64；此处转 string 会破坏 BYTES 语义，
			// 但 sqlite/mysql 的文本列同样回 []byte，统一按字符串处理更符合 BI 展示预期。
		}
		return string(t)
	case time.Time:
		return t.UTC()
	case time.Duration:
		return t.String()
	case int64:
		if t > maxSafeInt || t < -maxSafeInt {
			return strconv.FormatInt(t, 10)
		}
		return t
	case uint64:
		if t > uint64(maxSafeInt) {
			return strconv.FormatUint(t, 10)
		}
		return int64(t)
	default:
		return t
	}
}

// MapQueryError 把执行错误映射为业务码：超时 B0513，其余 B0514（摘要脱敏截断）。
func MapQueryError(err error) *errcode.BizError {
	if err == nil {
		return nil
	}
	s := strings.ToLower(err.Error())
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) ||
		strings.Contains(s, "timeout") || strings.Contains(s, "deadline") {
		return errcode.New(bizcode.B0513, errcode.WithCause(err))
	}
	return errcode.New(bizcode.B0514,
		errcode.WithMsg("查询执行失败: "+truncateText(err.Error(), 200)),
		errcode.WithCause(err))
}
