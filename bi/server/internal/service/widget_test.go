package service_test

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/service"
)

func widgetItem(tempID, typ string, x, y, w, h, z int) service.WidgetItem {
	return service.WidgetItem{
		TempID: tempID,
		Type:   typ,
		Name:   fmt.Sprintf("%s@%d", typ, x),
		X:      x, Y: y, W: w, H: h, Z: z,
		Option:     types.JSONRaw(`{"title":{"text":"标题"}}`),
		DataConfig: types.JSONRaw(`{"kind":"static","value":{"text":"hi"}}`),
	}
}

func saveOK(t *testing.T, ctx context.Context, svc *service.WidgetService, screenID uint, items ...service.WidgetItem) *service.SaveWidgetsResp {
	t.Helper()
	out, err := svc.Save(ctx, screenID, service.SaveWidgetsReq{Widgets: items})
	if err != nil {
		t.Fatalf("全量保存失败: %v", err)
	}
	return out
}

// saveN 造 n 个坐标互不重叠的组件并一次保存。
func saveNOK(t *testing.T, ctx context.Context, svc *service.WidgetService, screenID uint, n int) (*service.SaveWidgetsResp, error) {
	t.Helper()
	items := make([]service.WidgetItem, 0, n)
	for i := 0; i < n; i++ {
		items = append(items, widgetItem(fmt.Sprintf("tmp-%d-%d", screenID, i), "bar", (i%8)*100, (i/8)*100, 90, 90, 50))
	}
	return svc.Save(ctx, screenID, service.SaveWidgetsReq{Widgets: items})
}

func countWidgetsOK(t *testing.T, ctx context.Context, svc *service.WidgetService, screenID uint) int {
	t.Helper()
	list, err := svc.List(ctx, screenID)
	if err != nil {
		t.Fatalf("组件列表失败: %v", err)
	}
	return len(list)
}

func TestSaveWidgetsOrderIsArrayOrder(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "顺序屏")

	// 前端传的 z 一律被忽略：故意给乱序值。
	a := widgetItem("ta", "line", 0, 0, 300, 300, 99)
	b := widgetItem("tb", "pie", 400, 0, 300, 300, 1)
	c := widgetItem("tc", "bar", 800, 0, 300, 300, 7)
	resp := saveOK(t, ctx, wsvc, screen.ID, a, b, c)

	if len(resp.Widgets) != 3 {
		t.Fatalf("回传组件数 = %d，期望 3", len(resp.Widgets))
	}
	for i, w := range resp.Widgets {
		if w.Z != i+1 {
			t.Errorf("第 %d 个组件 z = %d，期望按数组下标归一化为 %d", i, w.Z, i+1)
		}
		if w.ID == 0 {
			t.Errorf("第 %d 个组件未回填 id", i)
		}
		if w.SortHint == 0 || w.SortHint == i+1 {
			t.Errorf("第 %d 个组件 sortHint = %d，期望保留前端原始 z", i, w.SortHint)
		}
	}
	want := []string{"line", "pie", "bar"}
	for i, w := range resp.Widgets {
		if w.Type != want[i] {
			t.Errorf("第 %d 位类型 = %s，期望 %s", i, w.Type, want[i])
		}
	}
	// tempId → id 映射齐全，且与回传组件一致。
	for i, tempID := range []string{"ta", "tb", "tc"} {
		if got := resp.IDMap[tempID]; got != resp.Widgets[i].ID {
			t.Errorf("IDMap[%s] = %d，期望 %d", tempID, got, resp.Widgets[i].ID)
		}
	}

	// 按 z 升序读回，即数组顺序。
	back, err := wsvc.List(ctx, screen.ID)
	if err != nil {
		t.Fatalf("读回组件失败: %v", err)
	}
	for i := range back {
		if back[i].Type != want[i] || back[i].Z != i+1 {
			t.Errorf("读回第 %d 位 = %s(z=%d)，期望 %s(z=%d)", i, back[i].Type, back[i].Z, want[i], i+1)
		}
	}
}

func TestSaveWidgetsKeepsIDsAndDeletesMissing(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "增量屏")

	first := saveOK(t, ctx, wsvc, screen.ID,
		widgetItem("a", "title", 0, 0, 400, 60, 1),
		widgetItem("b", "pie", 0, 100, 400, 300, 2),
		widgetItem("c", "text", 0, 500, 400, 200, 3),
	)
	ids := map[string]uint{"a": first.IDMap["a"], "b": first.IDMap["b"], "c": first.IDMap["c"]}

	// 第二轮：a 带 id 更新、b 不提交即删除、d 新增，数组顺序也变了。
	a := widgetItem("a", "title", 0, 0, 500, 80, 1)
	a.ID = ids["a"]
	d := widgetItem("d", "number", 0, 100, 200, 200, 5)
	second := saveOK(t, ctx, wsvc, screen.ID, d, a)

	if len(second.Widgets) != 2 {
		t.Fatalf("组件数 = %d，期望 2", len(second.Widgets))
	}
	if second.Widgets[0].ID == 0 || second.Widgets[0].ID == ids["a"] {
		t.Errorf("新增项应拿到新 id，实际 %d", second.Widgets[0].ID)
	}
	if second.Widgets[1].ID != ids["a"] {
		t.Errorf("更新项 id 应稳定：实际 %d，期望 %d", second.Widgets[1].ID, ids["a"])
	}
	if second.IDMap["d"] != second.Widgets[0].ID || second.IDMap["a"] != ids["a"] {
		t.Errorf("IDMap = %v，期望含 a/d 的正确映射", second.IDMap)
	}
	if countWidgetsOK(t, ctx, wsvc, screen.ID) != 2 {
		t.Errorf("未提交的组件未被删除")
	}
	// 读回顺序 = 数组顺序（d 在前）。
	back, _ := wsvc.List(ctx, screen.ID)
	if back[0].Type != "number" || back[1].Type != "title" {
		t.Errorf("读回顺序 = %v/%v，期望 number/title", back[0].Type, back[1].Type)
	}
}

// 两者都无：后端用 uuid 生成 tempId 回填（DOC-04 §3.8 表格第 3 行）。
func TestSaveWidgetsGeneratesTempID(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "无tempId屏")

	in := widgetItem("", "text", 0, 0, 300, 100, 1)
	resp := saveOK(t, ctx, wsvc, screen.ID, in)
	if resp.Widgets[0].TempID == "" {
		t.Fatal("未提交 tempId 时后端应生成并回传")
	}
	if resp.IDMap[resp.Widgets[0].TempID] != resp.Widgets[0].ID {
		t.Errorf("生成的 tempId 未进映射: %+v", resp.IDMap)
	}
	// 再次保存带上真实 id，不产生重复（DOC-04 §8 检查项）。
	again := widgetItem(resp.Widgets[0].TempID, "text", 0, 0, 300, 100, 1)
	again.ID = resp.Widgets[0].ID
	second := saveOK(t, ctx, wsvc, screen.ID, again)
	if len(second.Widgets) != 1 || second.Widgets[0].ID != resp.Widgets[0].ID {
		t.Errorf("重复保存产生新组件: %+v", second.Widgets)
	}
}

func TestSaveWidgetsEmptyArrayClears(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "清空屏")
	if _, err := saveNOK(t, ctx, wsvc, screen.ID, 3); err != nil {
		t.Fatalf("保存失败: %v", err)
	}
	saveOK(t, ctx, wsvc, screen.ID)
	if n := countWidgetsOK(t, ctx, wsvc, screen.ID); n != 0 {
		t.Errorf("清空后组件数 = %d，期望 0", n)
	}
}

func TestSaveWidgetsTooMany(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "超限屏")
	if _, err := saveNOK(t, ctx, wsvc, screen.ID, 2); err != nil {
		t.Fatalf("基线保存失败: %v", err)
	}

	items := make([]service.WidgetItem, service.MaxWidgetsPerRequest+1)
	for i := range items {
		items[i] = widgetItem(fmt.Sprintf("t%d", i), "bar", 0, 0, 100, 100, 1)
	}
	_, err := wsvc.Save(ctx, screen.ID, service.SaveWidgetsReq{Widgets: items})
	if code := bizCode(t, err); code != "A0100" {
		t.Fatalf("129 个组件 = %q，期望 A0100", code)
	}
	if !hasField(fieldErrorsOf(t, err), "widgets") {
		t.Errorf("超限错误应落在 widgets: %+v", fieldErrorsOf(t, err))
	}
	if n := countWidgetsOK(t, ctx, wsvc, screen.ID); n != 2 {
		t.Errorf("超限保存后库里组件数 = %d，期望仍为 2", n)
	}
}

// 尺寸不合法必须整批回滚：一个组件坏，全部都不落库（DOC-04 §3.8 事务保证）。
func TestSaveWidgetsRejectsSmallWidgetAndRollbacks(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "尺寸屏")
	if _, err := saveNOK(t, ctx, wsvc, screen.ID, 5); err != nil {
		t.Fatalf("基线保存失败: %v", err)
	}

	good := widgetItem("g", "bar", 0, 0, 400, 400, 1)
	small := widgetItem("s", "pie", 500, 0, 19, 400, 2)
	_, err := wsvc.Save(ctx, screen.ID, service.SaveWidgetsReq{Widgets: []service.WidgetItem{good, small}})
	if code := bizCode(t, err); code != "A0100" {
		t.Fatalf("w<20 = %q，期望 A0100", code)
	}
	if !hasField(fieldErrorsOf(t, err), "widgets[1].w") {
		t.Errorf("错误应定位到 widgets[1].w: %+v", fieldErrorsOf(t, err))
	}
	if n := countWidgetsOK(t, ctx, wsvc, screen.ID); n != 5 {
		t.Errorf("校验失败后组件数 = %d，期望仍为 5（整事务回滚）", n)
	}

	// 高度同样受限。
	if _, err := wsvc.Save(ctx, screen.ID, service.SaveWidgetsReq{Widgets: []service.WidgetItem{widgetItem("h", "bar", 0, 0, 400, 19, 1)}}); bizCode(t, err) != "A0100" {
		t.Errorf("h<20 未被拒绝")
	}
}

func TestSaveWidgetsFieldValidation(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "字段屏")

	cases := []struct {
		name  string
		item  service.WidgetItem
		field string
	}{
		{"类型为空", widgetItem("e", "", 0, 0, 100, 100, 1), "widgets[0].type"},
		{"类型超长", widgetItem("e", strings.Repeat("t", 33), 0, 0, 100, 100, 1), "widgets[0].type"},
		{"名称超长", func() service.WidgetItem {
			i := widgetItem("e", "bar", 0, 0, 100, 100, 1)
			i.Name = strings.Repeat("n", 65)
			return i
		}(), "widgets[0].name"},
		{"负横坐标", widgetItem("e", "bar", -1, 0, 100, 100, 1), "widgets[0].x"},
		{"负纵坐标", widgetItem("e", "bar", 0, -1, 100, 100, 1), "widgets[0].y"},
		{"载荷超限", func() service.WidgetItem {
			i := widgetItem("e", "bar", 0, 0, 100, 100, 1)
			i.Option = types.JSONRaw(`{"big":"` + strings.Repeat("x", service.MaxWidgetPayloadBytes) + `"}`)
			return i
		}(), "widgets[0].option"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := wsvc.Save(ctx, screen.ID, service.SaveWidgetsReq{Widgets: []service.WidgetItem{tc.item}})
			if code := bizCode(t, err); code != "A0100" {
				t.Fatalf("错误码 = %q，期望 A0100", code)
			}
			if !hasField(fieldErrorsOf(t, err), tc.field) {
				t.Errorf("错误应定位到 %s: %+v", tc.field, fieldErrorsOf(t, err))
			}
			if n := countWidgetsOK(t, ctx, wsvc, screen.ID); n != 0 {
				t.Errorf("校验失败后残留 %d 个组件", n)
			}
		})
	}
}

// id 不属于本屏：这条校验要读库，位于事务内，必须触发真回滚。
func TestSaveWidgetsForeignIDRollbacks(t *testing.T) {
	ctx, svc, wsvc, db := setupScreen(t)
	a := mustScreen(t, ctx, svc, "甲屏")
	b := mustScreen(t, ctx, svc, "乙屏")
	first := saveOK(t, ctx, wsvc, a.ID, widgetItem("x", "bar", 0, 0, 100, 100, 1))
	_, err := saveNOK(t, ctx, wsvc, b.ID, 3)
	if err != nil {
		t.Fatalf("乙屏基线保存失败: %v", err)
	}

	steal := widgetItem("y", "bar", 0, 0, 100, 100, 1)
	steal.ID = first.Widgets[0].ID // 属于甲屏的 id 拿到乙屏提交
	_, saveErr := wsvc.Save(ctx, b.ID, service.SaveWidgetsReq{Widgets: []service.WidgetItem{steal}})
	if code := bizCode(t, saveErr); code != "A0100" {
		t.Fatalf("跨屏 id = %q，期望 A0100", code)
	}
	if !hasField(fieldErrorsOf(t, saveErr), "widgets[0].id") {
		t.Errorf("错误应落在 widgets[0].id: %+v", fieldErrorsOf(t, saveErr))
	}
	if n := countWidgetsOK(t, ctx, wsvc, b.ID); n != 3 {
		t.Errorf("乙屏组件数 = %d，期望仍为 3（事务已回滚）", n)
	}
	if n := countWidgetsOK(t, ctx, wsvc, a.ID); n != 1 {
		t.Errorf("甲屏被牵连，组件数 = %d", n)
	}
	var raw int64
	if err := db.Unscoped().Model(&entity.BiScreenWidget{}).Count(&raw).Error; err != nil {
		t.Fatalf("统计失败: %v", err)
	}
	if raw != 4 {
		t.Errorf("物理组件总数 = %d，期望 4（回滚未留下半截数据）", raw)
	}
}

func TestSaveWidgetsDuplicateIDInOneRequest(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "重复id屏")
	first := saveOK(t, ctx, wsvc, screen.ID, widgetItem("x", "bar", 0, 0, 100, 100, 1))

	dup := first.Widgets[0]
	again := widgetItem("y", "bar", 0, 0, 100, 100, 1)
	again.ID = dup.ID
	_, err := wsvc.Save(ctx, screen.ID, service.SaveWidgetsReq{Widgets: []service.WidgetItem{dup, again}})
	if code := bizCode(t, err); code != "A0100" {
		t.Fatalf("同一 id 提交两次 = %q，期望 A0100", code)
	}
}

func TestSaveWidgetsDatasetKindChecked(t *testing.T) {
	ctx, svc, wsvc, db := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "数据集屏")
	ds := entity.BiDataSet{Name: "月度销售额", DataSourceID: 1, SQLText: "SELECT 1", Status: entity.StatusEnabled, CreatorID: 1}
	if err := db.Create(&ds).Error; err != nil {
		t.Fatalf("造数据集失败: %v", err)
	}

	ok := widgetItem("q", "line", 0, 0, 400, 300, 1)
	ok.DataConfig = types.JSONRaw(fmt.Sprintf(`{"kind":"dataset","datasetId":%d,"params":{"year":"2026"}}`, ds.ID))
	resp := saveOK(t, ctx, wsvc, screen.ID, ok)
	if resp.Widgets[0].DataConfig.String() == "" {
		t.Error("dataConfig 未原样保存")
	}

	noID := widgetItem("r", "line", 0, 0, 400, 300, 1)
	noID.DataConfig = types.JSONRaw(`{"kind":"dataset"}`)
	if _, err := wsvc.Save(ctx, screen.ID, service.SaveWidgetsReq{Widgets: []service.WidgetItem{noID}}); bizCode(t, err) != "A0100" {
		t.Errorf("缺 datasetId = %q，期望 A0100", bizCode(t, err))
	}

	ghost := widgetItem("s", "line", 0, 0, 400, 300, 1)
	ghost.DataConfig = types.JSONRaw(`{"kind":"dataset","datasetId":4242}`)
	_, err := wsvc.Save(ctx, screen.ID, service.SaveWidgetsReq{Widgets: []service.WidgetItem{ghost}})
	if code := bizCode(t, err); code != "A0100" {
		t.Fatalf("不存在的 datasetId = %q，期望 A0100", code)
	}
	if !hasField(fieldErrorsOf(t, err), "widgets[0].dataConfig.datasetId") {
		t.Errorf("错误应落在 dataConfig.datasetId: %+v", fieldErrorsOf(t, err))
	}
	if n := countWidgetsOK(t, ctx, wsvc, screen.ID); n != 1 {
		t.Errorf("失败的 dataset 校验污染了库，组件数 = %d", n)
	}
}

func TestSaveWidgetsUnknownScreen(t *testing.T) {
	ctx, _, wsvc, _ := setupScreen(t)
	_, err := wsvc.Save(ctx, 4242, service.SaveWidgetsReq{Widgets: []service.WidgetItem{widgetItem("a", "bar", 0, 0, 100, 100, 1)}})
	if code := bizCode(t, err); code != "B0520" {
		t.Errorf("错误码 = %q，期望 B0520", code)
	}
	if _, err := wsvc.List(ctx, 4242); bizCode(t, err) != "B0520" {
		t.Errorf("List 未知大屏 = %q，期望 B0520", bizCode(t, err))
	}
}

// 后端不校验 type 枚举，新增组件类型免改后端（DOC-04 §5.1）。
func TestSaveWidgetsAcceptsUnknownType(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "自定义类型屏")
	custom := widgetItem("u", "my-fancy-gauge", 0, 0, 200, 200, 1)
	resp := saveOK(t, ctx, wsvc, screen.ID, custom)
	if resp.Widgets[0].Type != "my-fancy-gauge" {
		t.Errorf("type = %s，期望原样保留", resp.Widgets[0].Type)
	}
}

func TestSingleWidgetEndpoints(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "单组件屏")
	if _, err := saveNOK(t, ctx, wsvc, screen.ID, 2); err != nil {
		t.Fatalf("基线保存失败: %v", err)
	}

	created, err := wsvc.Create(ctx, screen.ID, widgetItem("", "number", 0, 400, 300, 200, 0))
	if err != nil {
		t.Fatalf("新增组件失败: %v", err)
	}
	if created.Z != 3 {
		t.Errorf("追加组件 z = %d，期望接在末尾 3", created.Z)
	}

	updated, err := wsvc.Update(ctx, screen.ID, created.ID, widgetItem("", "number", 10, 410, 320, 220, 3))
	if err != nil {
		t.Fatalf("更新组件失败: %v", err)
	}
	if updated.X != 10 || updated.W != 320 {
		t.Errorf("更新未生效: %+v", updated)
	}

	if _, err := wsvc.Update(ctx, screen.ID, 9999, widgetItem("", "number", 0, 0, 100, 100, 1)); bizCode(t, err) != "A0400" {
		t.Errorf("更新不存在组件 = %q，期望 A0400", bizCode(t, err))
	}
	if _, err := wsvc.Create(ctx, 4242, widgetItem("", "number", 0, 0, 100, 100, 1)); bizCode(t, err) != "B0520" {
		t.Errorf("在未知大屏下新增 = %q，期望 B0520", bizCode(t, err))
	}

	if err := wsvc.Delete(ctx, screen.ID, created.ID); err != nil {
		t.Fatalf("删除组件失败: %v", err)
	}
	if err := wsvc.Delete(ctx, screen.ID, created.ID); bizCode(t, err) != "A0400" {
		t.Errorf("重复删除组件 = %q，期望 A0400", bizCode(t, err))
	}
	if n := countWidgetsOK(t, ctx, wsvc, screen.ID); n != 2 {
		t.Errorf("删除后组件数 = %d，期望 2", n)
	}
}

// option/dataConfig 必须逐字节透传，后端不解析内容。
func TestSaveWidgetsPayloadRoundTrip(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	screen := mustScreen(t, ctx, svc, "透传屏")
	in := widgetItem("p", "table", 0, 0, 600, 400, 1)
	in.Option = types.JSONRaw(`{"columns":[{"name":"month","label":"月份"}],"nested":{"deep":[1,2,3]}}`)
	in.DataConfig = types.JSONRaw(`{"kind":"static","value":{"columns":[],"rows":[{"month":"1月","amount":120}]}}`)
	resp := saveOK(t, ctx, wsvc, screen.ID, in)

	if got := resp.Widgets[0].Option.String(); got != string(in.Option) {
		t.Errorf("option 透传失败:\n got %s\nwant %s", got, in.Option)
	}
	if got := resp.Widgets[0].DataConfig.String(); got != string(in.DataConfig) {
		t.Errorf("dataConfig 透传失败:\n got %s\nwant %s", got, in.DataConfig)
	}

	// 完全不给 option/dataConfig：落库 {} ，读回也应是空对象而非 null。
	bare := service.WidgetItem{Type: "text", Name: "裸组件", X: 0, Y: 0, W: 100, H: 100}
	bareResp := saveOK(t, ctx, wsvc, screen.ID, bare)
	if got := bareResp.Widgets[0].Option.String(); got != "{}" {
		t.Errorf("缺省 option = %q，期望 {}", got)
	}
}
