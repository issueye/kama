package service_test

import (
	"context"
	"strings"
	"testing"

	"bi/internal/model/types"
	"bi/internal/service"
	"kama/backend/pkg/quota"
)

// P1-2 业务判定点（真库）：导出/导入功能键、每屏组件数、最小刷新、资源存储。

func gateCtx(features []string) context.Context {
	ctx := quota.WithLimits(context.Background(), quota.Limits{
		"assetStorageMB": 1, "widgetsPerScreen": 2, "minRefreshSec": 5,
	})
	ctx = quota.WithFeatures(ctx, features)
	return quota.WithEnforcement(ctx, true)
}

func TestScreenExportImportFeatureGate(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	row := mustScreen(t, ctx, svc, "功能门禁屏")

	off := gateCtx(nil)
	on := gateCtx([]string{"screen_export", "screen_import"})

	if _, err := svc.Export(off, row.ID); err == nil || !strings.Contains(err.Error(), "B0543") {
		t.Fatalf("无 screen_export 导出应 B0543，实际 %v", err)
	}
	exported, err := svc.Export(on, row.ID)
	if err != nil {
		t.Fatalf("有 screen_export 导出应放行: %v", err)
	}
	if _, err := svc.Import(off, 1, exported, "tester", "127.0.0.1"); err == nil || !strings.Contains(err.Error(), "B0543") {
		t.Fatalf("无 screen_import 导入应 B0543，实际 %v", err)
	}
	if _, err := svc.Import(on, 1, exported, "tester", "127.0.0.1"); err != nil {
		t.Fatalf("有 screen_import 导入应放行: %v", err)
	}
}

func TestWidgetsPerScreenAndMinRefreshGate(t *testing.T) {
	ctx, svc, widgets, _ := setupScreen(t)
	row := mustScreen(t, ctx, svc, "组件配额屏")
	gate := gateCtx(nil)

	mk := func(n int) []service.WidgetItem {
		items := make([]service.WidgetItem, n)
		for i := range items {
			items[i] = service.WidgetItem{
				Type: "bar", Name: "组件", X: 0, Y: i * 10, W: 100, H: 100,
				Option: types.JSONRaw(`{}`), DataConfig: types.JSONRaw(`{"kind":"static"}`),
			}
		}
		return items
	}
	if _, err := widgets.Save(gate, row.ID, service.SaveWidgetsReq{Widgets: mk(3)}); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Fatalf("组件数超 widgetsPerScreen=2 应 B0540，实际 %v", err)
	}
	if _, err := widgets.Save(gate, row.ID, service.SaveWidgetsReq{Widgets: mk(2)}); err != nil {
		t.Fatalf("组件数达上限应放行: %v", err)
	}
	// 单个新增越限同样拒绝。
	if _, err := widgets.Create(gate, row.ID, mk(1)[0]); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Fatalf("单增组件超限应 B0540，实际 %v", err)
	}

	// 大屏刷新间隔低于 minRefreshSec=5 拒绝，达下限与不刷新放行。
	if _, err := svc.Create(gate, 1, service.ScreenReq{Name: "快刷屏", RefreshInterval: 1}); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Fatalf("刷新间隔 1s 应 B0540，实际 %v", err)
	}
	if _, err := svc.Create(gate, 1, service.ScreenReq{Name: "合规屏", RefreshInterval: 5}); err != nil {
		t.Fatalf("刷新间隔 5s 应放行: %v", err)
	}
}

func TestAssetStorageGate(t *testing.T) {
	_, svc := setupAsset(t)
	t.Chdir(t.TempDir())
	gate := gateCtx(nil) // assetStorageMB=1

	// 1MB 上限内上传放行（png 魔数 + 填充至约 600KB）。
	content := append(pngUpload(), make([]byte, 600<<10)...)
	if _, err := svc.Upload(gate, 1, "素材一", "", content); err != nil {
		t.Fatalf("存储上限内上传应放行: %v", err)
	}
	// 再传 600KB 累计超 1MB → B0540。
	if _, err := svc.Upload(gate, 1, "素材二", "", content); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Fatalf("累计超 assetStorageMB 应 B0540，实际 %v", err)
	}
}
