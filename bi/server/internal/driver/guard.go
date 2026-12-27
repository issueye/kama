package driver

import (
	"encoding/json"
	"strings"

	"bi/internal/bizcode"
	"kama/backend/pkg/errcode"
)

// MaskPassword 是数据源口令的出参掩码（DOC-04 §3.5）：响应永远只出现它，
// 前端原样回传也表示"不修改口令"。
const MaskPassword = "******"

// DatasetParam 是数据集声明的参数（bi_dataset.params_json 的数组元素，DOC-02 §3.2）。
type DatasetParam struct {
	Name         string `json:"name"`
	Label        string `json:"label,omitempty"`
	DefaultValue string `json:"defaultValue,omitempty"`
	Required     bool   `json:"required,omitempty"`
}

// blockedWords 精确词边界黑名单（DOC-02 §5.5 规则 4，大写比较）。
// INTO 刻意不在这里：INSERT INTO 已被 INSERT 拦截，而 SELECT ... INTO 按 §5.5
// 采用"放行"方案（取数场景合法，写副作用由只读账号兜底）；INTO OUTFILE 由 OUTFILE 拦截。
var blockedWords = map[string]struct{}{
	"INSERT": {}, "UPDATE": {}, "DELETE": {}, "DROP": {}, "ALTER": {}, "CREATE": {},
	"TRUNCATE": {}, "REPLACE": {}, "MERGE": {}, "GRANT": {}, "REVOKE": {},
	"EXEC": {}, "EXECUTE": {}, "CALL": {}, "SET": {}, "LOCK": {}, "SHUTDOWN": {},
	"VACUUM": {}, "ATTACH": {}, "DETACH": {}, "LOAD": {}, "OUTFILE": {}, "DUMPFILE": {},
	"SYSOBJECTS": {},
}

// blockedPrefixes 词前缀黑名单：SQL Server 扩展存储过程与 Oracle 动态性能视图等。
// Oracle 的 V$ 视图里 $ 属于标识符字符，因此 V_ 与 V$ 两种写法都要拦。
var blockedPrefixes = []string{"XP_", "SP_", "V_", "V$", "SYSCOMMAND"}

// sqlLex 是 guard 的单遍扫描结果。
type sqlLex struct {
	cleaned strings.Builder // 注释已去除（替换为空格），字面量原样保留
	masked  strings.Builder // 在 cleaned 基础上，字符串/标识符字面量内容打空格
	semi    bool            // 注释与字面量之外出现过的 ';'（多语句信号）
}

// lexSQL 状态机：处理 '...'（” 与 \ 转义）、"..."、`...`、[...]、--行注释、/*..*/块注释。
func lexSQL(s string) sqlLex {
	var lx sqlLex
	i := 0
	flush := func(seg string) {
		lx.cleaned.WriteString(seg)
		lx.masked.WriteString(seg)
	}
	for i < len(s) {
		c := s[i]
		switch c {
		case '\'', '"', '`':
			seg, ok := scanQuoted(s, i)
			if !ok { // 引号未闭合：按字面保留，交给数据库报错
				flush(s[i:])
				return lx
			}
			lx.cleaned.WriteString(seg)
			lx.masked.WriteString(maskQuoted(seg))
			i += len(seg)
		case '[':
			if end := strings.IndexByte(s[i:], ']'); end < 0 {
				flush(s[i:])
				return lx
			} else {
				seg := s[i : i+end+1]
				lx.cleaned.WriteString(seg)
				lx.masked.WriteString("[]" + strings.Repeat(" ", max(0, end-1)))
				i += len(seg)
			}
		case '-':
			if i+1 < len(s) && s[i+1] == '-' {
				lx.cleaned.WriteByte(' ')
				lx.masked.WriteByte(' ')
				if nl := strings.IndexByte(s[i:], '\n'); nl >= 0 {
					i += nl // 保留换行
				} else {
					return lx
				}
				continue
			}
			flush("-")
			i++
		case '/':
			if i+1 < len(s) && s[i+1] == '*' {
				if end := strings.Index(s[i+2:], "*/"); end >= 0 {
					lx.cleaned.WriteByte(' ')
					lx.masked.WriteByte(' ')
					i += 2 + end + 2
				} else {
					// 未闭合块注释：整体视为注释吞掉
					return lx
				}
				continue
			}
			flush("/")
			i++
		case ';':
			lx.semi = true
			flush(";")
			i++
		default:
			flush(string(c))
			i++
		}
	}
	return lx
}

// scanQuoted 返回含首尾引号的完整字面量；未闭合时返回 false。
func scanQuoted(s string, start int) (string, bool) {
	q := s[start]
	i := start + 1
	for i < len(s) {
		c := s[i]
		if c == '\\' && q != '`' { // MySQL 反引号不支持反斜杠转义
			i += 2
			continue
		}
		if c == q {
			if i+1 < len(s) && s[i+1] == q { // 双写转义
				i += 2
				continue
			}
			return s[start : i+1], true
		}
		i++
	}
	return "", false
}

// maskQuoted 把字面量内容打空格（保长度、保引号），关键字扫描因此看不见字符串内部。
func maskQuoted(seg string) string {
	q := seg[0]
	end := len(seg) - 1
	if end <= 1 {
		return seg
	}
	if q == '[' {
		return "[]" + strings.Repeat(" ", end-2) + "]"
	}
	return string(q) + strings.Repeat(" ", end-1) + string(q)
}

// Guard 校验并清洗 SQL（DOC-02 §5.5）：返回去掉首尾空白与末尾分号的原文（注释保留）。
// 违规返回 *errcode.BizError：空句 B0510，多语句/非只读 B0511。
func Guard(rawSQL string) (string, error) {
	s := strings.TrimSpace(rawSQL)
	for strings.HasSuffix(s, ";") {
		s = strings.TrimSpace(strings.TrimSuffix(s, ";"))
	}
	if s == "" {
		return "", errcode.New(bizcode.B0510)
	}

	lx := lexSQL(s)
	cleaned := strings.TrimSpace(lx.cleaned.String())
	masked := lx.masked.String()
	if cleaned == "" || strings.TrimSpace(masked) == "" {
		// 只剩注释/空白（含 "-- x" 这类）：视为空句
		return "", errcode.New(bizcode.B0510)
	}
	// 注释剥离后再查残留分号：保证 "SELECT 1 /* ; */" 放行、"SELECT 1; DROP" 拦截。
	if lx.semi {
		return "", errcode.New(bizcode.B0511, errcode.WithMsg("SQL 不被允许：检测到多条语句（分号）"))
	}

	words := extractWords(masked)
	if len(words) == 0 {
		return "", errcode.New(bizcode.B0510)
	}
	if first := words[0]; first != "SELECT" && first != "WITH" {
		return "", errcode.New(bizcode.B0511, errcode.WithMsg("SQL 必须以 SELECT 或 WITH 开头，检测到: "+first))
	}
	for _, w := range words {
		if _, bad := blockedWords[w]; bad {
			return "", errcode.New(bizcode.B0511, errcode.WithMsg("SQL 包含不被允许的关键字: "+w))
		}
		for _, p := range blockedPrefixes {
			if strings.HasPrefix(w, p) {
				return "", errcode.New(bizcode.B0511, errcode.WithMsg("SQL 包含不被允许的标识前缀: "+w))
			}
		}
	}
	return cleaned, nil
}

// extractWords 从（已去注释、已掩码的）SQL 中提取词并统一大写，供关键字判定。
// 词字符集含 _ $ #，与 SQL 标识符习惯对齐；因此 "select_tbl" 是一个整体词，不会误判 SELECT。
func extractWords(s string) []string {
	var words []string
	var cur strings.Builder
	flush := func() {
		if cur.Len() > 0 {
			words = append(words, strings.ToUpper(cur.String()))
			cur.Reset()
		}
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if isIdentStart(c) || c >= '0' && c <= '9' || c == '$' || c == '#' {
			cur.WriteByte(c)
			continue
		}
		flush()
	}
	flush()
	return words
}

// BindParams 把 SQL 中的 :name 占位符转换为位置参数 '?'（GORM 会按方言重绑定为 $1/@P1），
// 值一律走驱动参数下发，**绝不做字符串拼接**（DOC-02 §5.5 规则 8 / 必测用例 11）。
// 返回 *errcode.BizError：必填缺失 B0512（data.missing）、使用未声明参数 A0100。
func BindParams(sqlText string, params []DatasetParam, values map[string]any) (string, []any, error) {
	lx := lexSQL(strings.TrimSpace(sqlText))
	trimmed := strings.TrimSpace(lx.cleaned.String())
	if trimmed == "" {
		return "", nil, errcode.New(bizcode.B0510)
	}
	declared := make(map[string]DatasetParam, len(params))
	for _, p := range params {
		declared[p.Name] = p
	}

	var out strings.Builder
	var args []any
	var missing []string
	missingSeen := map[string]struct{}{}

	i := 0
	for i < len(trimmed) {
		c := trimmed[i]
		switch c {
		case '\'', '"', '`':
			seg, ok := scanQuoted(trimmed, i)
			if !ok {
				out.WriteString(trimmed[i:])
				i = len(trimmed)
				continue
			}
			out.WriteString(seg)
			i += len(seg)
		case '[':
			if end := strings.IndexByte(trimmed[i:], ']'); end >= 0 {
				out.WriteString(trimmed[i : i+end+1])
				i += end + 1
				continue
			}
			out.WriteByte(c)
			i++
		case ':':
			// PostgreSQL :: 类型转换（如 a::text）：原样保留。
			if i+1 < len(trimmed) && trimmed[i+1] == ':' {
				out.WriteString("::")
				i += 2
				continue
			}
			j := i + 1
			for j < len(trimmed) && (isIdentStart(trimmed[j]) || trimmed[j] >= '0' && trimmed[j] <= '9') {
				j++
			}
			name := trimmed[i+1 : j]
			if name == "" { // 普通冒号（如时间字面量误落在字符串外）
				out.WriteByte(':')
				i++
				continue
			}
			v, provided := values[name]
			if provided && v == nil {
				provided = false // 显式 null 不算"已提供"，必填参数应报缺失
			}
			p, ok := declared[name]
			switch {
			case provided:
				// 用入参值
			case ok && p.DefaultValue != "":
				v = p.DefaultValue
			case ok:
				if p.Required {
					if _, dup := missingSeen[name]; !dup {
						missingSeen[name] = struct{}{}
						missing = append(missing, name)
					}
				}
				v = nil
			default:
				return "", nil, errcode.New(errcode.A0100, errcode.WithMsg("SQL 使用了未声明的参数: "+name))
			}
			out.WriteByte('?')
			args = append(args, v)
			i = j
		default:
			out.WriteByte(c)
			i++
		}
	}

	if len(missing) > 0 {
		return "", nil, errcode.New(bizcode.B0512, errcode.WithData(map[string]any{"missing": missing}))
	}
	return out.String(), args, nil
}

// ParseParams 解 bi_dataset.params_json；解出对象形态时按单元素处理，空值返回 nil。
func ParseParams(raw []byte) []DatasetParam {
	if len(raw) == 0 {
		return nil
	}
	var arr []DatasetParam
	if err := json.Unmarshal(raw, &arr); err == nil {
		return arr
	}
	var one DatasetParam
	if err := json.Unmarshal(raw, &one); err == nil && one.Name != "" {
		return []DatasetParam{one}
	}
	return nil
}
