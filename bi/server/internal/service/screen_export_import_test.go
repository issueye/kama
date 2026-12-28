package service_test

import (
	"strings"
	"testing"

	"bi/internal/model/types"
	"bi/internal/service"
)

func exportableWidgets() []service.WidgetItem {
	return []service.WidgetItem{
		{Type: "text", Name: "T1", X: 10, Y: 20, W: 200, H: 60, Z: 1,
			Option:     types.JSONRaw(`{"groupId":"g-1","title":{"show":false}}`),
			DataConfig: types.JSONRaw(`{"kind":"static","value":{"text":"导出来源文本"}}`)},
		{Type: "bar", Name: "T2", X: 30, Y: 40, W: 480, H: 300, Z: 2,
			Option:     types.JSONRaw(`{"groupId":"g-1"}`),
			DataConfig: types.JSONRaw(`{"kind":"static","value":{"categories":["a"],"series":[{"name":"s","data":[1]}]}}`)},
		{Type: "time", Name: "T3", X: 50, Y: 60, W: 300, H: 120, Z: 3,
			Option:     types.JSONRaw(`{"part":"hour"}`),
			DataConfig: types.JSONRaw(`{"kind":"static","value":{}}`)},
	}
}

// 导出 → 导入 全链路往返：元数据、组件数、z 连续、option（编组）透传、来源主键重建。
func TestScreenExportImportRoundTrip(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)

	src := mustScreen(t, ctx, svc, "导出来源")
	if _, err := wsvc.Save(ctx, src.ID, service.SaveWidgetsReq{Widgets: exportableWidgets()}); err != nil {
		t.Fatalf("保存组件失败: %v", err)
	}

	exported, err := svc.Export(ctx, src.ID)
	if err != nil {
		t.Fatalf("Export 失败: %v", err)
	}
	if exported.Version != service.ScreenExportVersion {
		t.Fatalf("version 应为 %q，实际 %q", service.ScreenExportVersion, exported.Version)
	}
	if exported.Screen.Name != "导出来源" || len(exported.Widgets) != 3 {
		t.Fatalf("导出载荷不符: name=%q widgets=%d", exported.Screen.Name, len(exported.Widgets))
	}

	imported, err := svc.Import(ctx, 9, exported, "tester", "127.0.0.1")
	if err != nil {
		t.Fatalf("Import 失败: %v", err)
	}
	if imported.ID == src.ID {
		t.Fatalf("导入必须产生新大屏 id，不能复用来源 id")
	}
	// 源屏「导出来源」已存在 → 首导即冲突，后缀（导入）
	if imported.Name != "导出来源（导入）" || imported.Status != "draft" {
		t.Fatalf("导入元数据不符: name=%q status=%q", imported.Name, imported.Status)
	}

	detail, err := svc.Get(ctx, imported.ID)
	if err != nil {
		t.Fatalf("读取导入结果失败: %v", err)
	}
	if len(detail.Widgets) != 3 {
		t.Fatalf("导入组件数应为 3，实际 %d", len(detail.Widgets))
	}
	for i, w := range detail.Widgets {
		if w.Z != i+1 {
			t.Fatalf("z 应按数组下标重排，widgets[%d].z=%d", i, w.Z)
		}
	}
	// 编组关系经 option.groupId 透传：导入后同组组件仍共享 groupId
	if got := string(detail.Widgets[0].Option); !strings.Contains(got, `"groupId":"g-1"`) {
		t.Fatalf("导入后 option.groupId 丢失: %s", got)
	}
	if !strings.Contains(string(detail.Widgets[1].Option), `"groupId":"g-1"`) {
		t.Fatalf("组件 2 的 groupId 丢失: %s", string(detail.Widgets[1].Option))
	}
}

// 同名导入自动加「（导入N）」后缀，不覆盖现有大屏。
func TestScreenImportNameConflictSuffix(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	src := mustScreen(t, ctx, svc, "同名屏")
	if _, err := wsvc.Save(ctx, src.ID, service.SaveWidgetsReq{Widgets: exportableWidgets()[:1]}); err != nil {
		t.Fatalf("保存组件失败: %v", err)
	}
	exported, err := svc.Export(ctx, src.ID)
	if err != nil {
		t.Fatalf("Export 失败: %v", err)
	}

	first, err := svc.Import(ctx, 2, exported, "tester", "127.0.0.1")
	if err != nil {
		t.Fatalf("首次导入失败: %v", err)
	}
	if first.Name != "同名屏（导入）" {
		t.Fatalf("存在同名源屏时应加（导入）后缀，实际 %q", first.Name)
	}
	second, err := svc.Import(ctx, 2, exported, "tester", "127.0.0.1")
	if err != nil {
		t.Fatalf("二次导入失败: %v", err)
	}
	if second.Name != "同名屏（导入2）" {
		t.Fatalf("再次冲突时后缀应递增，实际 %q", second.Name)
	}
}

// 导入校验：nil / 版本白名单 / 名称必填 / 组件数量上限 / 组件字段非法。
func TestScreenImportValidation(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)

	if _, err := svc.Import(ctx, 1, nil, "tester", "127.0.0.1"); bizCode(t, err) != "A0100" {
		t.Fatalf("nil 载荷应 A0100，实际 %s", bizCode(t, err))
	}

	badVersion := &service.ScreenExportFile{Version: "2", Screen: service.ScreenExportMeta{Name: "x"}}
	if _, err := svc.Import(ctx, 1, badVersion, "tester", "127.0.0.1"); !hasField(fieldErrorsOf(t, err), "version") {
		t.Fatalf("版本非法应报 version 字段")
	}

	noName := &service.ScreenExportFile{Version: service.ScreenExportVersion}
	if _, err := svc.Import(ctx, 1, noName, "tester", "127.0.0.1"); !hasField(fieldErrorsOf(t, err), "screen.name") {
		t.Fatalf("缺名称应报 screen.name 字段")
	}

	tooMany := &service.ScreenExportFile{
		Version: service.ScreenExportVersion,
		Screen:  service.ScreenExportMeta{Name: "x"},
		Widgets: make([]service.WidgetItem, service.MaxWidgetsPerRequest+1),
	}
	if _, err := svc.Import(ctx, 1, tooMany, "tester", "127.0.0.1"); bizCode(t, err) != "A0100" {
		t.Fatalf("超组件上限应 A0100")
	}

	badWidget := &service.ScreenExportFile{
		Version: service.ScreenExportVersion,
		Screen:  service.ScreenExportMeta{Name: "x"},
		Widgets: []service.WidgetItem{{Type: "", Name: "", X: 0, Y: 0, W: 10, H: 10}},
	}
	if _, err := svc.Import(ctx, 1, badWidget, "tester", "127.0.0.1"); len(fieldErrorsOf(t, err)) == 0 {
		t.Fatalf("非法组件应返回字段错误")
	}
}

// 导出不存在的大屏 → B0520。
func TestScreenExportNotFound(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	if _, err := svc.Export(ctx, 999999); bizCode(t, err) != "B0520" {
		t.Fatalf("导出不存在大屏应 B0520")
	}
}
