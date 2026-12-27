package service_test

import (
	"context"
	"testing"

	"bi/internal/repository"
	"bi/internal/service"
	"bi/internal/testutil"
)

func setupComposite(t *testing.T) (context.Context, *service.CompositeService) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	return context.Background(), service.NewCompositeService(repository.NewCompositeRepo(db))
}

func mustComposite(t *testing.T, ctx context.Context, svc *service.CompositeService, name string) *service.CompositeDetail {
	t.Helper()
	out, err := svc.Create(ctx, 1, service.CompositeReq{
		Name: name,
		Widgets: []service.CompositeWidgetItem{
			{Type: "stat", Name: "A", X: 40, Y: 100, W: 280, H: 120, Z: 1},
			{Type: "stat", Name: "B", X: 340, Y: 100, W: 280, H: 120, Z: 2},
		},
	})
	if err != nil {
		t.Fatalf("创建组合 %s 失败: %v", name, err)
	}
	return out
}

func TestCompositeNormalize(t *testing.T) {
	ctx, svc := setupComposite(t)

	out := mustComposite(t, ctx, svc, "KPI 双卡")
	// 包围盒：minX=40/minY=100 → 相对坐标 (0,0)/(300,0)，包围盒 580x120。
	if out.Widgets[0].X != 0 || out.Widgets[0].Y != 0 {
		t.Fatalf("首组件应归一化到原点，实际 (%d,%d)", out.Widgets[0].X, out.Widgets[0].Y)
	}
	if out.Widgets[1].X != 300 || out.Widgets[1].Y != 0 {
		t.Fatalf("次组件相对坐标应为 (300,0)，实际 (%d,%d)", out.Widgets[1].X, out.Widgets[1].Y)
	}
	if out.Width != 580 || out.Height != 120 {
		t.Fatalf("包围盒应为 580x120，实际 %dx%d", out.Width, out.Height)
	}

	_, err := svc.Create(ctx, 1, service.CompositeReq{Name: "KPI 双卡", Widgets: []service.CompositeWidgetItem{
		{Type: "stat", Name: "A", X: 0, Y: 0, W: 100, H: 100, Z: 1},
	}})
	if bizCode(t, err) != "A0100" {
		t.Fatalf("重名组合应回 A0100，实际 %v", err)
	}
}

func TestCompositeEmptyReject(t *testing.T) {
	ctx, svc := setupComposite(t)

	_, err := svc.Create(ctx, 1, service.CompositeReq{Name: "空组合", Widgets: []service.CompositeWidgetItem{}})
	if bizCode(t, err) != "A0100" {
		t.Fatalf("空组件组合应回 A0100，实际 %v", err)
	}
}

func TestCompositeUpdateReplace(t *testing.T) {
	ctx, svc := setupComposite(t)

	out := mustComposite(t, ctx, svc, "待替换")
	updated, err := svc.Update(ctx, out.ID, service.CompositeReq{
		Name: "待替换",
		Widgets: []service.CompositeWidgetItem{
			{Type: "text", Name: "唯—", X: 10, Y: 20, W: 200, H: 60, Z: 9},
		},
	})
	if err != nil {
		t.Fatalf("替换组合组件失败: %v", err)
	}
	if len(updated.Widgets) != 1 || updated.Widgets[0].X != 0 || updated.Widgets[0].Y != 0 {
		t.Fatalf("替换后应归一化为单组件原点，实际 %#v", updated.Widgets)
	}
	if updated.Width != 200 || updated.Height != 60 {
		t.Fatalf("替换后包围盒应为 200x60，实际 %dx%d", updated.Width, updated.Height)
	}
}

func TestCompositeDelete(t *testing.T) {
	ctx, svc := setupComposite(t)

	out := mustComposite(t, ctx, svc, "待删除")
	if err := svc.Delete(ctx, out.ID); err != nil {
		t.Fatalf("删除组合失败: %v", err)
	}
	if _, err := svc.Get(ctx, out.ID); bizCode(t, err) != "B0523" {
		t.Fatalf("删除后查询应回 B0523，实际 %v", err)
	}
}
