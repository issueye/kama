package service

import (
	"context"
	"fmt"
	"testing"

	"bi/internal/model/entity"
)

func TestDatasetService_ScriptIntegration(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()

	// 1. 测试 TestScript 在线调试
	testReq := TestScriptReq{
		Script: `
			const base = Number(params.base || 100);
			return [
				{ category: '手机', sales: base * 1.5 },
				{ category: '电脑', sales: base * 2.0 }
			];
		`,
		Params: map[string]any{"base": 200},
	}
	testRes, err := env.dtSvc.TestScript(ctx, testReq)
	if err != nil {
		t.Fatalf("TestScript failed: %v", err)
	}
	if len(testRes.QueryResult.Rows) != 2 {
		t.Fatalf("expected 2 rows, got %d", len(testRes.QueryResult.Rows))
	}
	if fmt.Sprintf("%v", testRes.QueryResult.Rows[0]["sales"]) != "300" {
		t.Errorf("expected 300, got %v", testRes.QueryResult.Rows[0]["sales"])
	}

	// 2. 创建脚本数据源与数据集
	scriptDS := &entity.BiDataSource{
		Name: "测试脚本引擎", Type: entity.DSScript,
		Status: entity.StatusEnabled, CreatorID: 1,
	}
	if err := env.db.Create(scriptDS).Error; err != nil {
		t.Fatalf("create script datasource failed: %v", err)
	}

	dtReq := DatasetReq{
		Name:         "脚本测试数据集",
		DataSourceID: scriptDS.ID,
		SQLText:      testReq.Script,
		Remark:       "脚本测试",
	}
	created, err := env.dtSvc.Create(ctx, 1, dtReq)
	if err != nil {
		t.Fatalf("create script dataset failed: %v", err)
	}

	if len(created.Fields) != 2 {
		t.Errorf("expected 2 inferred fields, got %d", len(created.Fields))
	}

	// 3. 测试 Execute 动态取数接口
	execRes, err := env.dtSvc.Execute(ctx, created.ID, QueryReq{
		Params: map[string]any{"base": 500},
	})
	if err != nil {
		t.Fatalf("Execute script dataset failed: %v", err)
	}
	if len(execRes.Rows) != 2 {
		t.Fatalf("expected 2 rows, got %d", len(execRes.Rows))
	}
	if fmt.Sprintf("%v", execRes.Rows[1]["sales"]) != "1000" {
		t.Errorf("expected sales 1000, got %v", execRes.Rows[1]["sales"])
	}
}

// TestDatasetService_ScriptDBQuery 脚本内 db.query 直查数据库数据源并加工成对象返回（M24）。
func TestDatasetService_ScriptDBQuery(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()

	bizPath := makeBizSQLite(t)
	ds := env.createSQLiteDS(t, "业务演示库", bizPath)

	// 1. db.query + :name 参数绑定 + 对象加工返回（amount>300 → i=4..12 共 9 行，合计 7200）
	res, err := env.dtSvc.TestScript(ctx, TestScriptReq{
		Script: `
			const r = db.query(` + fmt.Sprintf("%d", ds.ID) + `,
				'SELECT month, amount FROM sales WHERE year = :year AND amount > :min ORDER BY month',
				{ year: 2026, min: 300 });
			console.log('命中行数:', r.total);
			return {
				months: r.rows.map((row) => row.month),
				total: r.rows.reduce((s, row) => s + row.amount, 0)
			};
		`,
	})
	if err != nil {
		t.Fatalf("TestScript db.query failed: %v", err)
	}
	if len(res.QueryResult.Rows) != 1 {
		t.Fatalf("expected 1 merged row, got %d", len(res.QueryResult.Rows))
	}
	row := res.QueryResult.Rows[0]
	if fmt.Sprintf("%v", row["total"]) != "7200" {
		t.Errorf("expected total 7200, got %v", row["total"])
	}
	if months, ok := row["months"].([]any); !ok || len(months) != 9 {
		t.Errorf("expected 9 months, got %v", row["months"])
	}
	if len(res.Logs) != 1 || res.Logs[0] != "命中行数: 9" {
		t.Errorf("logs mismatch: %v", res.Logs)
	}

	// 2. 直接返回 rows（对象数组）
	res2, err := env.dtSvc.TestScript(ctx, TestScriptReq{
		Script: `
			const r = db.query(` + fmt.Sprintf("%d", ds.ID) + `, 'SELECT month, amount FROM sales WHERE month = :m', { m: '2026-3' });
			return r.rows;
		`,
	})
	if err != nil {
		t.Fatalf("TestScript rows passthrough failed: %v", err)
	}
	if len(res2.QueryResult.Rows) != 1 || fmt.Sprintf("%v", res2.QueryResult.Rows[0]["month"]) != "2026-3" {
		t.Fatalf("unexpected rows: %v", res2.QueryResult.Rows)
	}

	// 3. 防护：script / http 数据源拒绝；非 SELECT 被 Guard 拒绝
	scriptDS := &entity.BiDataSource{Name: "脚本源", Type: entity.DSScript, Status: entity.StatusEnabled, CreatorID: 1}
	if err := env.db.Create(scriptDS).Error; err != nil {
		t.Fatal(err)
	}
	_, err = env.dtSvc.TestScript(ctx, TestScriptReq{
		Script: `return db.query(` + fmt.Sprintf("%d", scriptDS.ID) + `, 'SELECT 1');`,
	})
	if err == nil {
		t.Fatal("expected script-type datasource rejection")
	}

	_, err = env.dtSvc.TestScript(ctx, TestScriptReq{
		Script: `return db.query(` + fmt.Sprintf("%d", ds.ID) + `, 'DELETE FROM sales');`,
	})
	if err == nil {
		t.Fatal("expected Guard rejection for DELETE")
	}

	// 4. 不存在的数据源
	_, err = env.dtSvc.TestScript(ctx, TestScriptReq{
		Script: `return db.query(99999, 'SELECT 1');`,
	})
	if err == nil {
		t.Fatal("expected missing datasource error")
	}
}
