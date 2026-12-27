package crud

import (
	"context"

	"kama/backend/pkg/adminserver/dashboard"
)

// DashboardOptions 描述一个 CRUD 模块要向工作台贡献什么。
// 键名即契约里约定的字段名（如 stats.announcements、stats.published、recentAnnounces）。
type DashboardOptions struct {
	// TotalKey 是「总数」在工作台 stats 中的键名（如 "announcements"）；为空则不统计总数
	TotalKey string
	// PublishedKey 是「已发布数」的键名（如 "published"）；与 PublishedStatus 同时给出才生效
	PublishedKey string
	// PublishedStatus 是「已发布」在实体 status 列上的取值（如 1）
	PublishedStatus int
	// ListKey 是「最新列表」在工作台 data 顶层的键名（如 "recentAnnounces"）；为空则不贡献列表
	ListKey string
	// Orders 是最新列表的排序，缺省 created_at DESC
	Orders []string
}

// DashboardContributor 是通用 CRUD 仓储的工作台贡献实现。
//
// 业务模块在 RegisterDI 里构造一次、由模块持有即可（模块随后自动被内核识别为工作台贡献者），
// 统计与列表查询全部走仓储公开 API，业务代码无需手写查询、也不必触碰 GORM。
type DashboardContributor[T any] struct {
	repo *Repository[T]
	opts DashboardOptions
}

// NewDashboardContributor 构造工作台贡献者；Orders 缺省为 created_at DESC。
func NewDashboardContributor[T any](repo *Repository[T], opts DashboardOptions) *DashboardContributor[T] {
	if len(opts.Orders) == 0 {
		opts.Orders = []string{"created_at DESC"}
	}
	return &DashboardContributor[T]{repo: repo, opts: opts}
}

// Contribution 实现 adminserver/dashboard.Contributor。
func (c *DashboardContributor[T]) Contribution(ctx context.Context, limit int) (dashboard.Section, error) {
	section := dashboard.Section{Stats: map[string]int64{}, Fields: map[string]any{}}

	if c.opts.TotalKey != "" {
		page, err := c.repo.FindPage(ctx, 1, 1, nil)
		if err != nil {
			return dashboard.Section{}, err
		}
		section.Stats[c.opts.TotalKey] = page.Total
	}

	if c.opts.PublishedKey != "" {
		status := c.opts.PublishedStatus
		page, err := c.repo.FindPage(ctx, 1, 1, c.repo.BuildFilter("", nil, &status, nil))
		if err != nil {
			return dashboard.Section{}, err
		}
		section.Stats[c.opts.PublishedKey] = page.Total
	}

	if c.opts.ListKey != "" {
		page, err := c.repo.FindPage(ctx, 1, limit, nil, c.opts.Orders...)
		if err != nil {
			return dashboard.Section{}, err
		}
		items := page.List
		if items == nil {
			items = []T{}
		}
		section.Fields[c.opts.ListKey] = items
	}

	return section, nil
}
