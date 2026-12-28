package service_test

import (
	"context"
	"strings"
	"testing"

	"bi/internal/model/types"
	"bi/internal/repository"
	"bi/internal/service"
	"bi/internal/testutil"
)

// P1-6：导入/复制含 customScript/conditionScript 的屏 → warnings 提示 + 审计事件
// （只记处数不记原文）；无脚本屏无警告无审计。

type fakeAudit struct{ entries []string }

func (f *fakeAudit) Append(_ context.Context, username, action, detail, ip string) error {
	f.entries = append(f.entries, username+"|"+action+"|"+detail+"|"+ip)
	return nil
}

func scriptWidgets() []service.WidgetItem {
	return []service.WidgetItem{
		{Type: "text", Name: "脚本组件", W: 200, H: 60,
			Option:     types.JSONRaw(`{"events":[{"event":"click","actions":[{"id":"a1","type":"customScript","script":"ctx.toast('hi')"}]}]}`),
			DataConfig: types.JSONRaw(`{"kind":"static","value":{"text":"x"}}`)},
		{Type: "event-pipeline", Name: "管线", W: 100, H: 100,
			Option:     types.JSONRaw(`{"pipeline":{"enabled":true,"rules":[{"id":"r1","conditionScript":"packet.value > 1","actions":[]}]}}`),
			DataConfig: types.JSONRaw(`{"kind":"static","value":{}}`)},
	}
}

func TestScreenImportCopyWithScriptWarnsAndAudits(t *testing.T) {
	db := testutil.OpenSQLite(t)
	audit := &fakeAudit{}
	svc := service.NewScreenService(
		repository.NewScreenRepo(db), repository.NewWidgetRepo(db),
		repository.NewDatasetRepo(db), repository.NewDataSourceRepo(db), nil, audit)
	wsvc := service.NewWidgetService(repository.NewScreenRepo(db), repository.NewWidgetRepo(db))
	ctx := context.Background()

	src := mustScreen(t, ctx, svc, "含脚本屏")
	if _, err := wsvc.Save(ctx, src.ID, service.SaveWidgetsReq{Widgets: scriptWidgets()}); err != nil {
		t.Fatalf("保存组件失败: %v", err)
	}

	// 复制：warnings 点明 2 处脚本 + 审计 screen.copyWithScript，不含脚本原文。
	dup, err := svc.Copy(ctx, src.ID, 9, "alice", "10.0.0.1")
	if err != nil {
		t.Fatalf("Copy 失败: %v", err)
	}
	if len(dup.Warnings) != 1 || !strings.Contains(dup.Warnings[0], "2 处") {
		t.Fatalf("复制 warnings 不对: %v", dup.Warnings)
	}
	// P2-4 后另有 screen.create/copy 业务审计，脚本审计按动作筛。
	scriptAudits := func() []string {
		var out []string
		for _, e := range audit.entries {
			if strings.Contains(e, "WithScript|") {
				out = append(out, e)
			}
		}
		return out
	}
	if got := scriptAudits(); len(got) != 1 || !strings.Contains(got[0], "alice|screen.copyWithScript|") {
		t.Fatalf("复制审计不对: %v", audit.entries)
	}
	if strings.Contains(scriptAudits()[0], "ctx.toast") {
		t.Fatalf("审计不得记脚本原文: %s", audit.entries[0])
	}

	// 导入：导出后导入，warnings + 审计 screen.importWithScript。
	exported, err := svc.Export(ctx, src.ID)
	if err != nil {
		t.Fatal(err)
	}
	imported, err := svc.Import(ctx, 9, exported, "bob", "10.0.0.2")
	if err != nil {
		t.Fatalf("Import 失败: %v", err)
	}
	if len(imported.Warnings) != 1 || !strings.Contains(imported.Warnings[0], "2 处") {
		t.Fatalf("导入 warnings 不对: %v", imported.Warnings)
	}
	if got := scriptAudits(); len(got) != 2 || !strings.Contains(got[1], "bob|screen.importWithScript|") {
		t.Fatalf("导入审计不对: %v", audit.entries)
	}

	// 无脚本屏：复制/导入无警告、无新增审计。
	plain := mustScreen(t, ctx, svc, "无脚本屏")
	if _, err := wsvc.Save(ctx, plain.ID, service.SaveWidgetsReq{Widgets: exportableWidgets()}); err != nil {
		t.Fatal(err)
	}
	dupPlain, err := svc.Copy(ctx, plain.ID, 9, "alice", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(dupPlain.Warnings) != 0 {
		t.Fatalf("无脚本复制不应警告: %v", dupPlain.Warnings)
	}
	if len(scriptAudits()) != 2 {
		t.Fatalf("无脚本复制不应落脚本审计: %v", audit.entries)
	}
}
