package service

import (
	"context"
	"strings"
	"testing"

	"bi/internal/model/entity"
	"bi/internal/model/types"
	"kama/backend/pkg/license"
	"kama/backend/pkg/quota"
)

// P1-2 判定点验收：功能键关→拒、开→放行；剩余配额三键；影子/无上下文放行。

func entitledCtx(limits map[string]int, features []string) context.Context {
	ctx := quota.WithLimits(context.Background(), quota.Limits(limits))
	ctx = quota.WithFeatures(ctx, features)
	return quota.WithEnforcement(ctx, true)
}

func fullLimits() map[string]int {
	return map[string]int{
		"assetStorageMB": 1, "widgetsPerScreen": 2, "minRefreshSec": 5,
	}
}

func TestEffectiveFeatures(t *testing.T) {
	reg := shadowRegistry()
	// 空清单跟随版本预设。
	got := effectiveFeatures(&license.Payload{Edition: "professional"}, reg)
	if len(got) != 2 {
		t.Fatalf("预设功能 = %v，期望 2 个", got)
	}
	// 显式清单全量生效，未知键丢弃。
	got = effectiveFeatures(&license.Payload{
		Edition: "professional", Features: []string{"screen_export", "bogus"},
	}, reg)
	if len(got) != 1 || got[0] != "screen_export" {
		t.Fatalf("显式功能 = %v，期望 [screen_export]", got)
	}
	// 免费版预设无功能。
	if got := effectiveFeatures(&license.Payload{Edition: "free"}, reg); len(got) != 0 {
		t.Fatalf("免费版功能 = %v，期望空", got)
	}
}

func TestEntitlementHelpers(t *testing.T) {
	ctx := entitledCtx(fullLimits(), []string{"screen_export"})

	if err := requireFeature(ctx, featureScreenExport, "大屏导出"); err != nil {
		t.Errorf("功能开应放行: %v", err)
	}
	if err := requireFeature(ctx, featureScreenImport, "大屏导入"); err == nil || !strings.Contains(err.Error(), "B0543") {
		t.Errorf("功能关应 B0543，实际 %v", err)
	}
	if err := checkWidgetsPerScreen(ctx, 2); err != nil {
		t.Errorf("组件数达上限应放行: %v", err)
	}
	if err := checkWidgetsPerScreen(ctx, 3); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Errorf("组件数超限应 B0540，实际 %v", err)
	}
	if err := checkMinRefreshSec(ctx, 0); err != nil {
		t.Errorf("不自动刷新应放行: %v", err)
	}
	if err := checkMinRefreshSec(ctx, 5); err != nil {
		t.Errorf("刷新间隔达下限应放行: %v", err)
	}
	if err := checkMinRefreshSec(ctx, 1); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Errorf("刷新间隔低于下限应 B0540，实际 %v", err)
	}
	if err := checkWidgetRefreshInterval(ctx, types.JSONRaw(`{"kind":"dataset","refreshInterval":1}`)); err == nil {
		t.Errorf("组件刷新间隔低于下限应拒绝")
	}
	if err := checkAssetStorage(ctx, 0, 1<<20); err != nil {
		t.Errorf("存储达上限应放行: %v", err)
	}
	if err := checkAssetStorage(ctx, 1<<20, 1); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Errorf("存储超限应 B0540，实际 %v", err)
	}

	// -1 无限。
	unlimited := entitledCtx(map[string]int{
		"assetStorageMB": -1, "widgetsPerScreen": -1, "minRefreshSec": -1,
	}, nil)
	if err := checkWidgetsPerScreen(unlimited, 10000); err != nil {
		t.Errorf("-1 组件数应放行: %v", err)
	}
	if err := checkAssetStorage(unlimited, 1<<40, 1<<40); err != nil {
		t.Errorf("-1 存储应放行: %v", err)
	}

	// 无授权上下文（投放通道/裸单测）不限制；影子模式整体放行。
	if err := requireFeature(context.Background(), featureScriptEngine, "脚本引擎"); err != nil {
		t.Errorf("无上下文应放行: %v", err)
	}
	shadow := quota.WithEnforcement(entitledCtx(fullLimits(), nil), false)
	if err := requireFeature(shadow, featureScriptEngine, "脚本引擎"); err != nil {
		t.Errorf("影子模式应放行: %v", err)
	}
	if err := checkWidgetsPerScreen(shadow, 10000); err != nil {
		t.Errorf("影子模式组件数应放行: %v", err)
	}

	// 强制模式下配额键缺失 fail-closed。
	missing := entitledCtx(map[string]int{}, nil)
	if err := checkWidgetsPerScreen(missing, 1); err == nil {
		t.Errorf("配额键缺失应拒绝")
	}
}

func TestDatasourceFeatureGate(t *testing.T) {
	env := setupData(t)
	off := entitledCtx(fullLimits(), nil)
	on := entitledCtx(fullLimits(), []string{featureHTTPDatasource})

	req := DataSourceReq{Name: "HTTP源", Type: entity.DSHTTP, Host: "http://127.0.0.1:9"}
	if _, err := env.dsSvc.Create(off, 1, req); err == nil || !strings.Contains(err.Error(), "B0543") {
		t.Fatalf("无 http_datasource 创建应 B0543，实际 %v", err)
	}
	created, err := env.dsSvc.Create(on, 1, req)
	if err != nil {
		t.Fatalf("有 http_datasource 创建应放行: %v", err)
	}
	// 降级后更新同样被拒。
	if _, err := env.dsSvc.Update(off, created.ID, req); err == nil || !strings.Contains(err.Error(), "B0543") {
		t.Fatalf("无功能更新应 B0543，实际 %v", err)
	}
}

func TestDatasetFeatureGate(t *testing.T) {
	env := setupData(t)
	off := entitledCtx(fullLimits(), nil)
	on := entitledCtx(fullLimits(), []string{featureScriptEngine, featureHTTPDatasource})

	// 内置脚本数据源（种子同款行，直接落库）。
	scriptDS := &entity.BiDataSource{Name: "脚本引擎", Type: entity.DSScript, Status: entity.StatusEnabled}
	if err := env.dsRepo.Create(context.Background(), scriptDS); err != nil {
		t.Fatalf("建脚本数据源失败: %v", err)
	}
	req := DatasetReq{Name: "脚本集", DataSourceID: scriptDS.ID, SQLText: "return [{v:1}];"}
	if _, err := env.dtSvc.Create(off, 1, req); err == nil || !strings.Contains(err.Error(), "B0543") {
		t.Fatalf("无 script_engine 建脚本数据集应 B0543，实际 %v", err)
	}
	created, err := env.dtSvc.Create(on, 1, req)
	if err != nil {
		t.Fatalf("有 script_engine 建脚本数据集应放行: %v", err)
	}
	// 执行与调试同样判定。
	if _, err := env.dtSvc.Execute(off, created.ID, QueryReq{}); err == nil || !strings.Contains(err.Error(), "B0543") {
		t.Fatalf("无功能执行脚本数据集应 B0543，实际 %v", err)
	}
	if _, err := env.dtSvc.TestScript(off, TestScriptReq{Script: "return 1;"}); err == nil || !strings.Contains(err.Error(), "B0543") {
		t.Fatalf("无功能调试脚本应 B0543，实际 %v", err)
	}
	if _, err := env.dtSvc.TestScript(on, TestScriptReq{Script: "return [{v:1}];"}); err != nil {
		t.Fatalf("有功能调试脚本应放行: %v", err)
	}
}
