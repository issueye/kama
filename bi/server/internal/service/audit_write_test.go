package service

import (
	"context"
	"strings"
	"testing"

	"bi/internal/config"
	"bi/internal/driver"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/script"
	"bi/internal/testutil"
	"kama/backend/pkg/cryptox"
)

type recordingAudit struct{ entries []string }

func (r *recordingAudit) Append(_ context.Context, username, action, detail, ip string) error {
	r.entries = append(r.entries, username+"|"+action+"|"+detail+"|"+ip)
	return nil
}

func (r *recordingAudit) has(action string) bool {
	for _, e := range r.entries {
		if strings.Contains(e, "|"+action+"|") {
			return true
		}
	}
	return false
}

// P2-4：screen/datasource/dataset 三域写操作落审计，操作者经 context 注入，
// 详情不含口令/SQL 原文。
func TestBusinessWriteAudit(t *testing.T) {
	db := testutil.OpenSQLite(t)
	audit := &recordingAudit{}
	ctx := WithAuditOperator(context.Background(), "alice", "10.0.0.9")

	screens := NewScreenService(repository.NewScreenRepo(db), repository.NewWidgetRepo(db),
		repository.NewDatasetRepo(db), repository.NewDataSourceRepo(db), nil, audit)
	scr, err := screens.Create(ctx, 1, ScreenReq{Name: "审计屏"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := screens.Update(ctx, scr.ID, ScreenReq{Name: "审计屏2"}); err != nil {
		t.Fatal(err)
	}
	if _, err := screens.Publish(ctx, scr.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := screens.Offline(ctx, scr.ID); err != nil {
		t.Fatal(err)
	}
	if err := screens.Delete(ctx, scr.ID); err != nil {
		t.Fatal(err)
	}

	cfg := config.Default()
	aead, err := cryptox.NewAead(testDSKey)
	if err != nil {
		t.Fatal(err)
	}
	mgr := driver.NewManager(cfg)
	t.Cleanup(mgr.CloseAll)
	dsRepo := repository.NewDataSourceRepo(db)
	dtRepo := repository.NewDatasetRepo(db)
	dsSvc := NewDataSourceService(dsRepo, aead, mgr, cfg, audit)
	eng := script.NewEngine()
	qSvc := NewQueryService(dsRepo, dtRepo, aead, mgr, cfg, eng)
	dtSvc := NewDatasetService(dtRepo, dsRepo, dsSvc, qSvc, eng, audit)

	status := entity.StatusEnabled
	ds, err := dsSvc.Create(ctx, 1, DataSourceReq{Name: "审计源", Type: entity.DSSqlite, FilePath: makeBizSQLite(t), Status: &status})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := dsSvc.Update(ctx, ds.ID, DataSourceReq{Name: "审计源2", Type: entity.DSSqlite, FilePath: ds.FilePath, Status: &status}); err != nil {
		t.Fatal(err)
	}
	if err := dsSvc.SetStatus(ctx, ds.ID, entity.StatusDisabled); err != nil {
		t.Fatal(err)
	}
	dt, err := dtSvc.Create(ctx, 1, DatasetReq{Name: "审计集", DataSourceID: ds.ID, SQLText: "SELECT month FROM sales"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := dtSvc.Update(ctx, dt.ID, DatasetReq{Name: "审计集2", DataSourceID: ds.ID, SQLText: "SELECT month FROM sales"}); err != nil {
		t.Fatal(err)
	}
	if err := dtSvc.Delete(ctx, dt.ID); err != nil {
		t.Fatal(err)
	}
	if err := dsSvc.Delete(ctx, ds.ID); err != nil {
		t.Fatal(err)
	}

	for _, action := range []string{
		ActScreenCreate, ActScreenUpdate, ActScreenPublish, ActScreenOffline, ActScreenDelete,
		ActDatasourceCreate, ActDatasourceUpdate, ActDatasourceStatus, ActDatasourceDelete,
		ActDatasetCreate, ActDatasetUpdate, ActDatasetDelete,
	} {
		if !audit.has(action) {
			t.Errorf("缺审计动作 %s，entries=%v", action, audit.entries)
		}
	}
	for _, e := range audit.entries {
		if !strings.HasPrefix(e, "alice|") || !strings.HasSuffix(e, "|10.0.0.9") {
			t.Errorf("审计操作者/IP 不对: %s", e)
		}
		if strings.Contains(e, "SELECT") {
			t.Errorf("审计不得记 SQL 原文: %s", e)
		}
	}
}

// P3-5：template/asset/announcement/widget/composite 写操作落审计（§6 缺口关闭）。
func TestRemainingDomainWriteAudit(t *testing.T) {
	db := testutil.OpenSQLite(t)
	audit := &recordingAudit{}
	ctx := WithAuditOperator(context.Background(), "bob", "10.0.0.8")

	announce := NewAnnouncementService(repository.NewAnnouncementRepo(db)).WithAudit(audit)
	ann, err := announce.Create(ctx, 1, AnnouncementPayload{Title: "审计公告", Content: "内容", Scope: "all"})
	if err != nil {
		t.Fatal(err)
	}
	if err := announce.UpdateStatus(ctx, ann.ID, entity.StatusDisabled); err != nil {
		t.Fatal(err)
	}
	if err := announce.Delete(ctx, ann.ID); err != nil {
		t.Fatal(err)
	}

	templates := NewTemplateService(repository.NewTemplateRepo(db),
		repository.NewScreenRepo(db), repository.NewWidgetRepo(db)).WithAudit(audit)
	tpl, err := templates.Create(ctx, 1, TemplateReq{Name: "审计模板"})
	if err != nil {
		t.Fatal(err)
	}
	if err := templates.Delete(ctx, tpl.ID); err != nil {
		t.Fatal(err)
	}

	composites := NewCompositeService(repository.NewCompositeRepo(db)).WithAudit(audit)
	comp, err := composites.Create(ctx, 1, CompositeReq{
		Name:    "审计组合",
		Widgets: []CompositeWidgetItem{{Type: "stat", Name: "A", X: 0, Y: 0, W: 100, H: 100, Z: 1}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := composites.Delete(ctx, comp.ID); err != nil {
		t.Fatal(err)
	}

	screens := NewScreenService(repository.NewScreenRepo(db), repository.NewWidgetRepo(db),
		repository.NewDatasetRepo(db), repository.NewDataSourceRepo(db), nil, audit)
	scr, err := screens.Create(ctx, 1, ScreenReq{Name: "审计组件屏"})
	if err != nil {
		t.Fatal(err)
	}
	widgets := NewWidgetService(repository.NewScreenRepo(db), repository.NewWidgetRepo(db)).WithAudit(audit)
	w, err := widgets.Create(ctx, scr.ID, WidgetItem{Type: "stat", Name: "指标", X: 0, Y: 0, W: 100, H: 100})
	if err != nil {
		t.Fatal(err)
	}
	if err := widgets.Delete(ctx, scr.ID, w.ID); err != nil {
		t.Fatal(err)
	}

	for _, action := range []string{
		ActAnnouncementCreate, ActAnnouncementStatus, ActAnnouncementDelete,
		ActTemplateCreate, ActTemplateDelete,
		ActCompositeCreate, ActCompositeDelete,
		ActWidgetCreate, ActWidgetDelete,
	} {
		if !audit.has(action) {
			t.Errorf("缺审计动作 %s，实际 %v", action, audit.entries)
		}
	}
	for _, e := range audit.entries {
		if !strings.HasPrefix(e, "bob|") {
			t.Errorf("审计操作者应为 bob: %s", e)
		}
	}
}
