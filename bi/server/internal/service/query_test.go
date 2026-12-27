package service

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"bi/internal/driver"
	"bi/internal/model/entity"
)

// TestQueryEndToEndWithSQLite 用 SQLite 当"外部数据源"跑真链路：
// 登记数据源 → 建数据集（自动字段推断）→ 取数 / 缺参 / 截断 / 排序 / 批量去重。
func TestQueryEndToEndWithSQLite(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()
	path := makeBizSQLite(t)
	ds := env.createSQLiteDS(t, "业务库", path)

	created, err := env.dtSvc.Create(ctx, 1, DatasetReq{
		Name: "月度销售额", DataSourceID: ds.ID,
		SQLText: "SELECT month, amount FROM sales WHERE year = :year ORDER BY month",
		Params:  []driver.DatasetParam{{Name: "year", Label: "年份", DefaultValue: "2026", Required: true}},
	})
	if err != nil {
		t.Fatalf("创建数据集失败: %v", err)
	}
	// analyze 自动写入 fields
	if len(created.Fields) != 2 || created.Fields[0].Name != "month" || created.Fields[0].DataType != "STRING" || created.Fields[1].DataType != "NUMBER" {
		t.Fatalf("字段推断结果: %#v", created.Fields)
	}

	res, err := env.qSvc.QueryDataset(ctx, created.ID, QueryReq{Params: map[string]any{"year": "2026"}})
	if err != nil {
		t.Fatalf("取数失败: %v", err)
	}
	if res.DatasetID != int64(created.ID) || res.Total != 12 || len(res.Rows) != 12 || res.Truncated {
		t.Fatalf("结果不对: total=%d truncated=%v", res.Total, res.Truncated)
	}
	if res.RefreshedAt.IsZero() || res.FromCache {
		t.Fatalf("refreshedAt/fromCache 不对: %#v", res)
	}
	if _, ok := res.Rows[0]["month"]; !ok {
		t.Fatalf("行结构不对: %#v", res.Rows[0])
	}

	// 缺必填参数（数据集声明 required 且无默认值）→ B0512 + missing[]
	noDef, err := env.dtSvc.Create(ctx, 1, DatasetReq{
		Name: "无默认年份", DataSourceID: ds.ID,
		SQLText: "SELECT month, amount FROM sales WHERE year = :year",
		Params:  []driver.DatasetParam{{Name: "year", Required: true}},
	})
	if err != nil {
		t.Fatal(err)
	}
	e := bizErr(t, func() error { _, err := env.qSvc.QueryDataset(ctx, noDef.ID, QueryReq{}); return err }())
	if e.Code.Code != "B0512" {
		t.Fatalf("缺参应 B0512, got %s", e.Code.Code)
	}
	raw, _ := json.Marshal(e.Data)
	if !strings.Contains(string(raw), `"missing":["year"]`) {
		t.Fatalf("data 应携带 missing[]: %s", raw)
	}

	// 行数上限：maxRows=5 时截断
	env.cfg.Query.MaxRows = 5
	env.mgr2Recfg()
	res2, err := env.qSvc.QueryDataset(ctx, created.ID, QueryReq{Params: map[string]any{"year": "2026"}, Limit: 50})
	if err != nil {
		t.Fatal(err)
	}
	if !res2.Truncated || len(res2.Rows) != 5 || res2.Total != 5 {
		t.Fatalf("应截断到 5 行: truncated=%v rows=%d", res2.Truncated, len(res2.Rows))
	}

	// ORDER BY 白名单包装
	res3, err := env.qSvc.QueryDataset(ctx, created.ID, QueryReq{Params: map[string]any{"year": "2026"}, OrderBy: "amount", OrderDir: "desc"})
	if err != nil {
		t.Fatalf("排序取数失败: %v", err)
	}
	first := res3.Rows[0]["amount"]
	last := res3.Rows[len(res3.Rows)-1]["amount"]
	if toF(first) <= toF(last) {
		t.Fatalf("降序不对: first=%v last=%v", first, last)
	}
	if e := bizErr(t, func() error {
		_, err := env.qSvc.QueryDataset(ctx, created.ID, QueryReq{OrderBy: "evil; DROP", OrderDir: "asc"})
		return err
	}()); e.Code.Code != "A0100" {
		t.Fatalf("非白名单排序字段应 A0100, got %s", e.Code.Code)
	}

	// 批量取数：同 datasetId+params 去重复用同一结果；坏 id 单项降级 error
	out := env.qSvc.QueryBatch(ctx, []BatchItem{
		{Key: "w1", Dataset: created.ID, Params: map[string]any{"year": "2026"}},
		{Key: "w2", Dataset: created.ID, Params: map[string]any{"year": "2026"}},
		{Key: "w3", Dataset: 99999},
	})
	r1, ok1 := out["w1"].(*driver.QueryResult)
	r2, ok2 := out["w2"].(*driver.QueryResult)
	if !ok1 || !ok2 || r1 != r2 {
		t.Fatalf("去重应复用同一结果: %T %T", out["w1"], out["w2"])
	}
	blob, _ := json.Marshal(out["w3"])
	if !strings.Contains(string(blob), `"error"`) || !strings.Contains(string(blob), "A0400") {
		t.Fatalf("失败项应为 error 占位: %s", blob)
	}

	// 数据源被禁用 → 取数 B0502
	if err := env.dsSvc.SetStatus(ctx, ds.ID, entity.StatusDisabled); err != nil {
		t.Fatal(err)
	}
	if e := bizErr(t, func() error { _, err := env.qSvc.QueryDataset(ctx, created.ID, QueryReq{}); return err }()); e.Code.Code != "B0502" {
		t.Fatalf("禁用数据源取数应 B0502, got %s", e.Code.Code)
	}
}

func toF(v any) float64 {
	switch t := v.(type) {
	case float64:
		return t
	case int64:
		return float64(t)
	default:
		return -1
	}
}

// mgr2Recfg 是测试辅助：cfg 指针与 Manager 共享，EffectiveLimit 每次现读，无需真重建。
func (e *dataEnv) mgr2Recfg() {}

// TestDatasetGuardAndPreview 覆盖：危险 SQL 建集即拒（B0511）、Preview、Analyze、删除保护。
func TestDatasetGuardAndPreview(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()
	path := makeBizSQLite(t)
	ds := env.createSQLiteDS(t, "演示库", path)

	if e := bizErr(t, func() error {
		_, err := env.dtSvc.Create(ctx, 1, DatasetReq{Name: "危险的", DataSourceID: ds.ID, SQLText: "SELECT 1; DROP TABLE sales"})
		return err
	}()); e.Code.Code != "B0511" {
		t.Fatalf("多语句建集应 B0511, got %s", e.Code.Code)
	}
	if e := bizErr(t, func() error {
		_, err := env.dtSvc.Create(ctx, 1, DatasetReq{Name: "空的", DataSourceID: ds.ID, SQLText: "   "})
		return err
	}()); e.Code.Code != "B0510" {
		t.Fatalf("空 SQL 应 B0510, got %s", e.Code.Code)
	}

	got, err := env.dtSvc.Analyze(ctx, AnalyzeReq{
		DataSourceID: ds.ID, SQLText: "SELECT month AS m, amount AS a FROM sales LIMIT 3", Params: map[string]any{},
	})
	if err != nil {
		t.Fatalf("analyze 失败: %v", err)
	}
	if len(got) != 2 || got[0].Name != "m" || got[1].Name != "a" || got[1].DataType != "NUMBER" {
		t.Fatalf("analyze 结果: %#v", got)
	}

	ok, err := env.dtSvc.Create(ctx, 1, DatasetReq{
		Name: "预览集", DataSourceID: ds.ID, SQLText: "SELECT month, amount FROM sales ORDER BY amount DESC",
	})
	if err != nil {
		t.Fatal(err)
	}
	pv, err := env.dtSvc.Preview(ctx, ok.ID, nil, 3)
	if err != nil {
		t.Fatalf("preview 失败: %v", err)
	}
	if len(pv.Rows) != 3 || pv.Total != 3 {
		t.Fatalf("preview 行数: %#v", pv)
	}

	// 被组件引用 → 删除 B0503
	w := entity.BiScreenWidget{ScreenID: 1, Type: "line", Name: "w",
		DataConfigJSON: []byte(`{"kind":"dataset","datasetId":` + jsonNumber(ok.ID) + `,"params":{}}`)}
	if err := env.db.Create(&w).Error; err != nil {
		t.Fatal(err)
	}
	if e := bizErr(t, env.dtSvc.Delete(ctx, ok.ID)); e.Code.Code != "B0503" {
		t.Fatalf("被组件引用删除应 B0503, got %s", e.Code.Code)
	}
}

func jsonNumber(id uint) string {
	b, _ := json.Marshal(id)
	return string(b)
}

var _ = filepath.Join
