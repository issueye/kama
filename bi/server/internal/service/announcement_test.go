package service_test

import (
	"context"
	"testing"
	"time"

	"bi/internal/repository"
	"bi/internal/service"
	"bi/internal/testutil"
	"kama/backend/pkg/pagex"
)

func setupAnnouncement(t *testing.T) (context.Context, *service.AnnouncementService) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	return context.Background(), service.NewAnnouncementService(repository.NewAnnouncementRepo(db))
}

func announcePayload() service.AnnouncementPayload {
	return service.AnnouncementPayload{
		Title: "维护通知", Content: "平台将于今晚 22:00 例行维护",
		Scope: "all", ScreenIDs: nil,
		BgColor: "#12325E", TextColor: "#E6EDF7",
		FontSize: 14, Speed: 20, Position: "top",
	}
}

func TestAnnouncementCreateAndList(t *testing.T) {
	ctx, svc := setupAnnouncement(t)

	out, err := svc.Create(ctx, 1, announcePayload())
	if err != nil {
		t.Fatalf("创建公告失败: %v", err)
	}
	if out.Status != 1 || out.Scope != "all" || out.Speed != 20 {
		t.Fatalf("默认字段不正确: %+v", out)
	}

	// 指定大屏范围 + 排序
	spec := announcePayload()
	spec.Title, spec.Scope, spec.ScreenIDs, spec.Sort = "发布会预告", "specified", []uint{1, 5}, 3
	specOut, err := svc.Create(ctx, 1, spec)
	if err != nil {
		t.Fatalf("创建指定范围公告失败: %v", err)
	}
	if len(specOut.ScreenIDs) != 2 || specOut.ScreenIDs[0] != 1 || specOut.ScreenIDs[1] != 5 {
		t.Fatalf("screenIds 应原样保留: %v", specOut.ScreenIDs)
	}
	// 重复与零值 ID 严格拒绝（不做静默清洗）
	dup := announcePayload()
	dup.Title, dup.Scope, dup.ScreenIDs = "重复ID", "specified", []uint{1, 5, 5}
	if _, err := svc.Create(ctx, 1, dup); bizCode(t, err) != "A0100" {
		t.Fatalf("重复大屏 ID 应返回 A0100, 实际 %v", err)
	}

	list, err := svc.List(ctx, pagex.Page{Page: 1, PageSize: 10}, service.AnnouncementQuery{})
	if err != nil {
		t.Fatalf("列表失败: %v", err)
	}
	if list.Total != 2 || list.List[0].Title != "维护通知" {
		t.Fatalf("列表应按 sort 升序: total=%d first=%s", list.Total, list.List[0].Title)
	}

	// 关键词过滤
	byKw, err := svc.List(ctx, pagex.Page{Page: 1, PageSize: 10}, service.AnnouncementQuery{Keyword: "维护"})
	if err != nil {
		t.Fatalf("关键词筛选失败: %v", err)
	}
	if byKw.Total != 1 {
		t.Fatalf("关键词筛选应只剩维护通知, total=%d", byKw.Total)
	}
}

func TestAnnouncementValidation(t *testing.T) {
	ctx, svc := setupAnnouncement(t)

	cases := []struct {
		name string
		mut  func(p *service.AnnouncementPayload)
		want string
	}{
		{"空标题", func(p *service.AnnouncementPayload) { p.Title = " " }, "title"},
		{"标题超长", func(p *service.AnnouncementPayload) { p.Title = string(make([]rune, 129)) }, "title"},
		{"空内容", func(p *service.AnnouncementPayload) { p.Content = "" }, "content"},
		{"内容超长", func(p *service.AnnouncementPayload) { p.Content = string(make([]rune, 1001)) }, "content"},
		{"指定范围无大屏", func(p *service.AnnouncementPayload) { p.Scope = "specified" }, "screenIds"},
		{"速度越界", func(p *service.AnnouncementPayload) { p.Speed = 3 }, "speed"},
		{"字号越界", func(p *service.AnnouncementPayload) { p.FontSize = 40 }, "fontSize"},
		{"时间窗倒置", func(p *service.AnnouncementPayload) {
			start := time.Now()
			end := start.Add(-time.Hour)
			p.StartAt, p.EndAt = &start, &end
		}, "endAt"},
	}
	for _, tc := range cases {
		p := announcePayload()
		tc.mut(&p)
		if _, err := svc.Create(ctx, 1, p); bizCode(t, err) != "A0100" {
			t.Fatalf("%s 应返回 A0100, 实际 %v", tc.name, err)
		}
	}
}

func TestAnnouncementUpdateStatusAndDelete(t *testing.T) {
	ctx, svc := setupAnnouncement(t)

	out, err := svc.Create(ctx, 1, announcePayload())
	if err != nil {
		t.Fatalf("创建失败: %v", err)
	}

	if err := svc.UpdateStatus(ctx, out.ID, 0); err != nil {
		t.Fatalf("停用失败: %v", err)
	}
	if err := svc.UpdateStatus(ctx, out.ID, 5); bizCode(t, err) != "A0100" {
		t.Fatalf("非法状态应返回 A0100, 实际 %v", err)
	}
	if err := svc.UpdateStatus(ctx, 99999, 1); bizCode(t, err) != "B0525" {
		t.Fatalf("公告不存在应返回 B0525, 实际 %v", err)
	}

	if err := svc.Delete(ctx, out.ID); err != nil {
		t.Fatalf("删除失败: %v", err)
	}
	if err := svc.Delete(ctx, out.ID); bizCode(t, err) != "B0525" {
		t.Fatalf("重复删除应返回 B0525, 实际 %v", err)
	}
}

func TestAnnouncementActiveForScreen(t *testing.T) {
	ctx, svc := setupAnnouncement(t)

	// 1. 全部大屏 + 启用
	all := announcePayload()
	if _, err := svc.Create(ctx, 1, all); err != nil {
		t.Fatalf("创建全部范围公告失败: %v", err)
	}
	// 2. 圈选大屏 5（sort 靠后）
	spec := announcePayload()
	spec.Title, spec.Scope, spec.ScreenIDs, spec.Sort = "发布会预告", "specified", []uint{5}, 3
	if _, err := svc.Create(ctx, 1, spec); err != nil {
		t.Fatalf("创建指定范围公告失败: %v", err)
	}
	// 3. 圈选大屏 9（不匹配）
	other := announcePayload()
	other.Title, other.Scope, other.ScreenIDs, other.Position = "其他屏公告", "specified", []uint{9}, "bottom"
	if _, err := svc.Create(ctx, 1, other); err != nil {
		t.Fatalf("创建其他范围公告失败: %v", err)
	}
	// 4. 时间窗未开始
	future := announcePayload()
	future.Title = "未来公告"
	start := time.Now().Add(time.Hour)
	future.StartAt = &start
	if _, err := svc.Create(ctx, 1, future); err != nil {
		t.Fatalf("创建未来公告失败: %v", err)
	}
	// 5. 已停用
	disabled := announcePayload()
	disabled.Title = "已停用公告"
	disabledOut, err := svc.Create(ctx, 1, disabled)
	if err != nil {
		t.Fatalf("创建停用公告失败: %v", err)
	}
	if err := svc.UpdateStatus(ctx, disabledOut.ID, 0); err != nil {
		t.Fatalf("停用失败: %v", err)
	}

	// 大屏 5：应命中 全部范围 + 圈选 5，未开始/停用/不匹配的都不返回
	items, err := svc.ActiveForScreen(ctx, 5)
	if err != nil {
		t.Fatalf("active 查询失败: %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("大屏 5 应命中 2 条公告, 实际 %d", len(items))
	}
	if items[0].Position != "top" || items[0].Content != all.Content {
		t.Fatalf("sort 升序第一项应为全部范围公告: %+v", items[0])
	}

	// 大屏 1：只命中全部范围
	items1, err := svc.ActiveForScreen(ctx, 1)
	if err != nil {
		t.Fatalf("active 查询失败: %v", err)
	}
	if len(items1) != 1 || items1[0].Content != all.Content {
		t.Fatalf("大屏 1 应只命中全部范围公告: %+v", items1)
	}
}
