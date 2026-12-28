package service

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"bi/internal/driver"
	"bi/internal/model/entity"
)

// P1-4 投放目标收紧（D6=A+B）：script db.query 限引用数据源、http 打内网被拒、
// 正常引用不受影响、发布含 script/http 数据集有强警告。

func TestPublishScopeScriptAndHTTP(t *testing.T) {
	ctx, env := setupPublish(t)

	// 本机 HTTP API（回环）：登录态可达，投放态必须被 SSRF 守卫拒绝。
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`[{"month":"2026-1","amount":100}]`))
	}))
	defer srv.Close()

	bizDS := env.createSQLiteDS(t, "投放业务库", makeBizSQLite(t))
	bizDataset, err := env.dtSvc.Create(ctx, 1, DatasetReq{
		Name: "业务销售额", DataSourceID: bizDS.ID,
		SQLText: "SELECT month, amount FROM sales WHERE year = 2026",
	})
	if err != nil {
		t.Fatalf("创建业务数据集失败: %v", err)
	}

	scriptDS := &entity.BiDataSource{Name: "脚本源", Type: entity.DSScript, Status: entity.StatusEnabled, CreatorID: 1}
	if err := env.db.Create(scriptDS).Error; err != nil {
		t.Fatal(err)
	}
	scriptDataset, err := env.dtSvc.Create(ctx, 1, DatasetReq{
		Name: "脚本汇总", DataSourceID: scriptDS.ID,
		SQLText: fmt.Sprintf("return db.query(%d, 'SELECT month, amount FROM sales WHERE year = 2026').rows;", bizDS.ID),
	})
	if err != nil {
		t.Fatalf("创建脚本数据集失败: %v", err)
	}

	httpDS := &entity.BiDataSource{Name: "内网API源", Type: entity.DSHTTP, Host: srv.URL, Status: entity.StatusEnabled, CreatorID: 1}
	if err := env.db.Create(httpDS).Error; err != nil {
		t.Fatal(err)
	}
	httpDataset, err := env.dtSvc.Create(ctx, 1, DatasetReq{
		Name: "HTTP销售额", DataSourceID: httpDS.ID, SQLText: "/data",
	})
	if err != nil {
		t.Fatalf("创建 HTTP 数据集失败: %v", err)
	}

	mkScreen := func(name string, widgets []WidgetItem) (uint, string, string, []string) {
		screen, err := env.screens.Create(ctx, 1, ScreenReq{Name: name})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := env.widgets.Save(ctx, screen.ID, SaveWidgetsReq{Widgets: widgets}); err != nil {
			t.Fatal(err)
		}
		published, err := env.screens.ChangeStatus(ctx, screen.ID, entity.ScreenPublished)
		if err != nil {
			t.Fatal(err)
		}
		return screen.ID, screen.Code, published.PublishToken, published.Warnings
	}

	// 屏一：只引用 script + http 数据集，未引用业务库数据集。
	_, code1, token1, warnings1 := mkScreen("收紧屏", []WidgetItem{
		{TempID: "w-s", Type: "line", Name: "脚本图", W: 600, H: 320, DataConfig: datasetConfig(scriptDataset.ID)},
		{TempID: "w-h", Type: "line", Name: "HTTP图", W: 600, H: 320, DataConfig: datasetConfig(httpDataset.ID)},
	})

	// 发布强警告：script 与 http 各一条并点名数据集。
	if len(warnings1) != 2 {
		t.Fatalf("发布警告应为 2 条，实际 %v", warnings1)
	}
	joined := strings.Join(warnings1, "\n")
	if !strings.Contains(joined, "脚本汇总") || !strings.Contains(joined, "HTTP销售额") {
		t.Fatalf("警告应点名数据集: %s", joined)
	}

	out, err := env.publish.QueryBatch(ctx, code1, token1, []BatchItem{
		{Key: "s", Dataset: scriptDataset.ID},
		{Key: "h", Dataset: httpDataset.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	blobS, _ := json.Marshal(out["s"])
	if !strings.Contains(string(blobS), "未被该大屏引用") {
		t.Fatalf("script db.query 查未引用数据源应被拒: %s", blobS)
	}
	blobH, _ := json.Marshal(out["h"])
	if !strings.Contains(string(blobH), `"B0544"`) {
		t.Fatalf("http 打回环应降级 B0544: %s", blobH)
	}

	// 登录态同一 script 数据集不受收紧影响（设计器口径不变）。
	if _, err := env.qSvc.QueryDataset(ctx, scriptDataset.ID, QueryReq{}); err != nil {
		t.Fatalf("登录态 script 取数不应受投放收紧影响: %v", err)
	}

	// 屏二：额外以隐藏 dataset 组件引用业务库数据集 → db.query 目标在白名单内，正常取数。
	_, code2, token2, _ := mkScreen("正常引用屏", []WidgetItem{
		{TempID: "w-s", Type: "line", Name: "脚本图", W: 600, H: 320, DataConfig: datasetConfig(scriptDataset.ID)},
		{TempID: "w-b", Type: "dataset", Name: "隐藏业务引用", Hidden: true, W: 100, H: 100, DataConfig: datasetConfig(bizDataset.ID)},
	})
	out2, err := env.publish.QueryBatch(ctx, code2, token2, []BatchItem{
		{Key: "s", Dataset: scriptDataset.ID},
		{Key: "b", Dataset: bizDataset.ID},
	})
	if err != nil {
		t.Fatal(err)
	}
	resS, ok := out2["s"].(*driver.QueryResult)
	if !ok || resS.Total != 12 {
		t.Fatalf("引用内 script 取数应正常: %#v", out2["s"])
	}
	if _, ok := out2["b"].(*driver.QueryResult); !ok {
		t.Fatalf("引用内业务数据集应正常: %#v", out2["b"])
	}

	// 纯 SQL 屏发布无警告。
	_, _, _, warnings3 := mkScreen("纯SQL屏", []WidgetItem{
		{TempID: "w-b", Type: "line", Name: "业务图", W: 600, H: 320, DataConfig: datasetConfig(bizDataset.ID)},
	})
	if len(warnings3) != 0 {
		t.Fatalf("纯 SQL 屏不应有发布警告: %v", warnings3)
	}
}
