// 本文件保留 repository 层的横切助手与哨兵错误。
//
// 迁移前它们寄居在 user.go（RBAC 域）；框架接管用户/角色/权限后那份实现被删除，
// 而这些助手是全部业务仓储共用的，因此单独成文。
//
// 哨兵必须是框架的同一批值（而不能各定义一份）：BI 的 service 层已改为直接复用
// 框架的 adminsvc.CheckNotFoundErr 做「仓储错误 → 业务码」翻译，它比较的是
// backend/pkg/adminserver/repository.ErrNotFound。本地再 errors.New 一份同文案的
// 哨兵，errors.Is 永远不命中，所有「资源不存在」都会被翻译成 B0100。
package repository

import (
	"strings"

	adminrepo "kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/pagex"
)

// 哨兵错误：repository 只报告「有没有」和「撞没撞唯一键」。
// 别名到框架实现，保证与框架 service 层的判定同源。
var (
	// ErrNotFound 表示按主键/唯一键未命中（含已被软删的行）。
	ErrNotFound = adminrepo.ErrNotFound
	// ErrDuplicate 表示写入撞上了数据库唯一索引。
	ErrDuplicate = adminrepo.ErrDuplicate
)

// wrap 把 GORM 的实现细节翻译成本包哨兵，避免 gorm 泄漏到 service。
// 直接复用框架实现：判定口径（含各方言的唯一键措辞）只维护一份。
func wrap(err error) error { return adminrepo.Wrap(err) }

// like 把用户输入包成 CONTAINS 语义的 LIKE 参数。
// 值以占位符下发（不拼接 SQL），因此通配符只影响匹配范围，不构成注入。
func like(s string) string { return "%" + strings.TrimSpace(s) + "%" }

// orderOrDefault 让列表在 sort 非法/缺省时给出稳定顺序，避免分页翻页时行漂移。
func orderOrDefault(p pagex.Page, def string) string {
	if o := p.Order(); o != "" {
		return o
	}
	return def
}
