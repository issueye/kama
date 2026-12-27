// Package pagex 提供分页入参/出参与排序子句解析。
package pagex

import (
	"fmt"
	"strings"
)

const (
	DefaultPageSize = 20
	MaxPageSize     = 200
)

// Page 是分页查询入参，直接用 ShouldBindQuery 绑定。
type Page struct {
	Page     int    `form:"page" json:"page"`
	PageSize int    `form:"pageSize" json:"pageSize"`
	Sort     string `form:"sort" json:"sort"`
}

// Normalize 把越界值收敛到合法区间：page >= 1，1 <= pageSize <= 200。
func (p *Page) Normalize() {
	if p.Page < 1 {
		p.Page = 1
	}
	if p.PageSize <= 0 {
		p.PageSize = DefaultPageSize
	}
	if p.PageSize > MaxPageSize {
		p.PageSize = MaxPageSize
	}
}

// Offset 供 repository 拼接 LIMIT/OFFSET；必须先 Normalize。
func (p Page) Offset() int {
	return (p.Page - 1) * p.PageSize
}

// Order 把 "createdAt:desc" 形式的 sort 转成 GORM 可用的列名排序；
// 非法输入返回空串，由调用方使用自己的默认排序，避免 SQL 注入。
func (p Page) Order() string {
	field, dir, _ := strings.Cut(strings.TrimSpace(p.Sort), ":")
	field = strings.TrimSpace(field)
	if field == "" || !isSafeIdent(field) {
		return ""
	}
	switch strings.ToLower(strings.TrimSpace(dir)) {
	case "", "asc":
		dir = "asc"
	case "desc":
		dir = "desc"
	default:
		return ""
	}
	return fmt.Sprintf("%s %s", SnakeCase(field), dir)
}

// PageResult 是列表接口 data 的固定结构。
type PageResult[T any] struct {
	List     []T   `json:"list"`
	Total    int64 `json:"total"`
	Page     int   `json:"page"`
	PageSize int   `json:"pageSize"`
	// QuotaLimit 只在"库内条数确实被授权上限裁剪过"时出现（由 quota.ClipPage 赋值）：
	// 值是本次生效的授权上限，前端据此说明"超出的部分未展示"。未被裁剪时省略该字段
	// （不能一见上限就提示——库内 3 条、上限 5 个时提示"最多显示 5 条"是假信息）。
	QuotaLimit int `json:"quotaLimit,omitempty"`
}

// NewPageResult 组装分页结果；list 为 nil 时输出 []，避免前端对 null 调用 map。
func NewPageResult[T any](list []T, total int64, p Page) PageResult[T] {
	if list == nil {
		list = []T{}
	}
	return PageResult[T]{List: list, Total: total, Page: p.Page, PageSize: p.PageSize}
}

func isSafeIdent(s string) bool {
	for _, r := range s {
		switch {
		case r == '_' || r == '.':
		case r >= '0' && r <= '9', r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z':
		default:
			return false
		}
	}
	return true
}

// SnakeCase 把 lowerCamelCase 字段名转成数据库列名，与 GORM 的命名策略保持一致。
func SnakeCase(s string) string {
	var sb strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'A' && c <= 'Z' {
			if i > 0 {
				sb.WriteByte('_')
			}
			sb.WriteByte(c + 32)
			continue
		}
		sb.WriteByte(c)
	}
	return sb.String()
}
