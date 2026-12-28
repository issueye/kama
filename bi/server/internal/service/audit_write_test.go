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
