package service_test

import (
	"context"
	"testing"

	"gorm.io/gorm"

	"bi/internal/repository"
	"bi/internal/service"
	"bi/internal/testutil"
)

func setupTemplate(t *testing.T) (context.Context, *service.TemplateService, *service.ScreenService, *service.WidgetService) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	tplRepo := repository.NewTemplateRepo(db)
	screenRepo := repository.NewScreenRepo(db)
	widgetRepo := repository.NewWidgetRepo(db)
	return context.Background(),
		service.NewTemplateService(tplRepo, screenRepo, widgetRepo),
		service.NewScreenService(screenRepo, widgetRepo, repository.NewDatasetRepo(db), repository.NewDataSourceRepo(db), repository.NewUserLookup(db), nil),
		service.NewWidgetService(screenRepo, widgetRepo)
}

func mustTemplate(t *testing.T, ctx context.Context, svc *service.TemplateService, name string) *service.TemplateDetail {
	t.Helper()
	out, err := svc.Create(ctx, 1, service.TemplateReq{Name: name})
	if err != nil {
		t.Fatalf("创建模板 %s 失败: %v", name, err)
	}
	return out
}

func TestTemplateCreateAndDuplicate(t *testing.T) {
	ctx, svc, _, _ := setupTemplate(t)

	out := mustTemplate(t, ctx, svc, "销售驾驶舱")
	if out.Width != 1920 || out.Height != 1080 {
		t.Fatalf("模板默认画布应为 1920x1080，实际 %dx%d", out.Width, out.Height)
	}
	if len(out.Widgets) != 0 {
		t.Fatalf("空白模板组件应为空，实际 %d", len(out.Widgets))
	}

	_, err := svc.Create(ctx, 1, service.TemplateReq{Name: "销售驾驶舱"})
	if bizCode(t, err) != "A0100" {
		t.Fatalf("重名模板应回 A0100，实际 %v", err)
	}
}

func TestTemplateSaveFromScreen(t *testing.T) {
	ctx, svc, screenSvc, widgetSvc := setupTemplate(t)

	screen := mustScreen(t, ctx, screenSvc, "来源大屏")
	_, err := widgetSvc.Save(ctx, screen.ID, service.SaveWidgetsReq{Widgets: []service.WidgetItem{
		{Type: "text", Name: "标题", X: 0, Y: 0, W: 200, H: 60, Z: 1},
		{Type: "stat", Name: "指标", X: 0, Y: 80, W: 200, H: 100, Z: 2},
	}})
	if err != nil {
		t.Fatalf("来源大屏写入组件失败: %v", err)
	}

	out, err := svc.SaveFromScreen(ctx, 1, screen.ID, service.TemplateFromScreenReq{Name: "由屏另存"})
	if err != nil {
		t.Fatalf("从大屏另存失败: %v", err)
	}
	if out.WidgetCount != 2 || len(out.Widgets) != 2 {
		t.Fatalf("模板应快照 2 个组件，实际 %d", out.WidgetCount)
	}
	if out.Width != 1920 {
		t.Fatalf("模板应继承大屏画布宽度，实际 %d", out.Width)
	}

	_, err = svc.SaveFromScreen(ctx, 1, 999999, service.TemplateFromScreenReq{Name: "不存在的屏"})
	if bizCode(t, err) != "B0520" {
		t.Fatalf("来源大屏不存在应回 B0520，实际 %v", err)
	}
}

func TestTemplateCreateScreen(t *testing.T) {
	ctx, svc, _, _ := setupTemplate(t)

	tpl := mustTemplate(t, ctx, svc, "建屏模板")
	_, err := svc.Update(ctx, tpl.ID, service.TemplateReq{
		Name: "建屏模板", Widgets: []service.TemplateWidgetItem{
			{Type: "text", Name: "标题", X: 10, Y: 10, W: 300, H: 80, Z: 1},
		},
	})
	if err != nil {
		t.Fatalf("模板写入组件失败: %v", err)
	}

	screen, err := svc.CreateScreen(ctx, 1, tpl.ID, service.TemplateCreateScreenReq{Name: "由模板建屏"})
	if err != nil {
		t.Fatalf("用模板建屏失败: %v", err)
	}
	if screen.Status != "draft" {
		t.Fatalf("由模板建屏应为 draft，实际 %s", screen.Status)
	}
	if len(screen.Widgets) != 1 {
		t.Fatalf("新大屏应有 1 个组件，实际 %d", len(screen.Widgets))
	}

	_, err = svc.CreateScreen(ctx, 1, 999999, service.TemplateCreateScreenReq{Name: "x"})
	if bizCode(t, err) != "B0522" {
		t.Fatalf("模板不存在应回 B0522，实际 %v", err)
	}
}

func TestTemplateDelete(t *testing.T) {
	ctx, svc, _, _ := setupTemplate(t)

	tpl := mustTemplate(t, ctx, svc, "待删除")
	if err := svc.Delete(ctx, tpl.ID); err != nil {
		t.Fatalf("删除模板失败: %v", err)
	}
	if _, err := svc.Get(ctx, tpl.ID); bizCode(t, err) != "B0522" {
		t.Fatalf("删除后查询应回 B0522，实际 %v", err)
	}

	var _ = gorm.ErrRecordNotFound
}
