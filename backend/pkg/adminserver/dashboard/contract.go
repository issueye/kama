// Package dashboard 定义工作台的业务贡献契约。
//
// 内核工作台只统计框架数据（用户 / 角色 / 审计 / 今日登录 + 最近动态），
// 业务侧的统计与最新列表由业务模块实现 Contributor 后自动注入——内核不感知任何业务实体。
//
// 与接口契约的关系：契约里 GET /api/dashboard 的 data 是「框架字段 + 业务字段」的并集，
// 业务字段（如 stats.announcements、recentAnnounces）一律来自本契约定义的贡献，而不是写进内核。
package dashboard

import "context"

// Section 是业务模块贡献给工作台的数据片段。
type Section struct {
	// Stats 合并进响应 data.stats（如 {"announcements": 3, "published": 1}）
	Stats map[string]int64 `json:"stats,omitempty"`
	// Fields 合并进响应 data 顶层（如 {"recentAnnounces": [...]}）
	Fields map[string]any `json:"fields,omitempty"`
}

// Contributor 由业务模块实现：内核在装配期自动收集实现了本接口的模块，并注入工作台。
type Contributor interface {
	// Contribution 返回本模块的工作台数据；limit 是「最新列表」的建议条数。
	Contribution(ctx context.Context, limit int) (Section, error)
}

// Apply 把业务贡献合并进工作台响应数据。
//
// 合并规则：**框架字段优先**——业务贡献不得覆盖 stats 中已存在的键，也不得覆盖 data 顶层已存在的键
// （避免业务模块覆盖 recentAudit 之类的框架字段）；多个业务模块之间按收集顺序先到先得。
func Apply(data map[string]any, sections []Section) {
	stats, ok := data["stats"].(map[string]any)
	if !ok {
		stats = map[string]any{}
		data["stats"] = stats
	}
	for _, section := range sections {
		for key, value := range section.Stats {
			if _, exists := stats[key]; !exists {
				stats[key] = value
			}
		}
		for key, value := range section.Fields {
			if _, exists := data[key]; !exists {
				data[key] = value
			}
		}
	}
}
