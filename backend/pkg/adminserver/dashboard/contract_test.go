package dashboard_test

import (
	"testing"

	"kama/backend/pkg/adminserver/dashboard"
)

// TestApplyMergesBusinessSections 校验业务贡献合并进工作台响应的规则。
func TestApplyMergesBusinessSections(t *testing.T) {
	data := map[string]any{
		"stats":       map[string]any{"users": int64(2), "roles": int64(3)},
		"recentAudit": []string{"a"},
	}
	sections := []dashboard.Section{
		{
			Stats:  map[string]int64{"announcements": 5, "users": 99},
			Fields: map[string]any{"recentAnnounces": []string{"n1"}, "recentAudit": []string{"被业务覆盖"}},
		},
		{
			Stats:  map[string]int64{"announcements": 123, "tickets": 7},
			Fields: map[string]any{"recentAnnounces": []string{"后来的模块"}},
		},
	}

	dashboard.Apply(data, sections)

	stats := data["stats"].(map[string]any)
	if stats["users"] != int64(2) {
		t.Fatalf("框架统计被业务覆盖: users=%v", stats["users"])
	}
	if stats["announcements"] != int64(5) {
		t.Fatalf("业务统计未写入或先到先得失效: announcements=%v", stats["announcements"])
	}
	if stats["tickets"] != int64(7) {
		t.Fatalf("第二个模块的统计未合并: tickets=%v", stats["tickets"])
	}
	if got := data["recentAudit"]; got.([]string)[0] != "a" {
		t.Fatalf("框架顶层字段被业务覆盖: recentAudit=%v", got)
	}
	if got := data["recentAnnounces"].([]string)[0]; got != "n1" {
		t.Fatalf("业务顶层字段未合并或先到先得失效: recentAnnounces=%v", data["recentAnnounces"])
	}
}

// TestApplyCreatesStatsMap 校验 data 缺少 stats 时合并不 panic。
func TestApplyCreatesStatsMap(t *testing.T) {
	data := map[string]any{}
	dashboard.Apply(data, []dashboard.Section{{Stats: map[string]int64{"announcements": 1}}})

	stats, ok := data["stats"].(map[string]any)
	if !ok {
		t.Fatalf("stats 应被补建为 map，实际 %T", data["stats"])
	}
	if stats["announcements"] != int64(1) {
		t.Fatalf("统计未合并: %v", stats)
	}
}
