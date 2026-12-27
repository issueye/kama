package script

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"bi/internal/bizcode"
	"bi/internal/driver"
	"kama/backend/pkg/errcode"
)

func TestScriptEngine_BasicArray(t *testing.T) {
	eng := NewEngine()
	script := `
		const list = [
			{ name: '北京', value: 100 },
			{ name: '上海', value: 150 },
			{ name: '广州', value: 80 }
		];
		console.log('生成测试数据成功, count =', list.length);
		return list;
	`
	res, err := eng.Execute(context.Background(), script, nil)
	if err != nil {
		t.Fatalf("execute failed: %v", err)
	}

	if len(res.QueryResult.Rows) != 3 {
		t.Errorf("expected 3 rows, got %d", len(res.QueryResult.Rows))
	}
	if len(res.Logs) != 1 || res.Logs[0] != "生成测试数据成功, count = 3" {
		t.Errorf("logs mismatch: %v", res.Logs)
	}
}

func TestScriptEngine_ParamsInjection(t *testing.T) {
	eng := NewEngine()
	script := `
		function main(params) {
			const factor = params.factor || 1;
			return [
				{ region: '华东', amount: 1000 * factor },
				{ region: '华北', amount: 800 * factor }
			];
		}
	`
	params := map[string]any{"factor": 3}
	res, err := eng.Execute(context.Background(), script, params)
	if err != nil {
		t.Fatalf("execute failed: %v", err)
	}

	if len(res.QueryResult.Rows) != 2 {
		t.Fatalf("expected 2 rows, got %d", len(res.QueryResult.Rows))
	}
	row0 := res.QueryResult.Rows[0]
	if row0["amount"] != int64(3000) && row0["amount"] != float64(3000) {
		t.Errorf("expected amount 3000, got %v", row0["amount"])
	}
}

func TestScriptEngine_TimeoutInterrupt(t *testing.T) {
	eng := NewEngine()
	script := `
		// 死循环代码
		while(true) {}
	`
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	_, err := eng.Execute(ctx, script, nil)
	if err == nil {
		t.Fatal("expected timeout error, got nil")
	}

	var bizErr *errcode.BizError
	if errors.As(err, &bizErr) {
		if bizErr.Code.Code != bizcode.B0513.Code && bizErr.Code.Code != bizcode.B0514.Code {
			t.Errorf("expected B0513 or B0514 error code, got %s", bizErr.Code.Code)
		}
	}
}

func TestScriptEngine_MultiShapeOutputs(t *testing.T) {
	eng := NewEngine()

	// 1. 嵌套包装对象
	wrapperScript := `return { code: 200, success: true, data: [{ name: 'A', val: 10 }, { name: 'B', val: 20 }] };`
	res1, err := eng.Execute(context.Background(), wrapperScript, nil)
	if err != nil || len(res1.QueryResult.Rows) != 2 {
		t.Fatalf("wrapper object failed: %v, rows: %v", err, res1.QueryResult.Rows)
	}

	// 2. 二维数组（含表头）
	matrixScript := `return [['城市', '数值'], ['北京', 100], ['上海', 200]];`
	res2, err := eng.Execute(context.Background(), matrixScript, nil)
	if err != nil || len(res2.QueryResult.Rows) != 2 {
		t.Fatalf("2D array with headers failed: %v, rows: %v", err, res2.QueryResult.Rows)
	}
	if res2.QueryResult.Rows[0]["城市"] != "北京" {
		t.Errorf("expected 北京, got %v", res2.QueryResult.Rows[0]["城市"])
	}

	// 3. 键值字典单对象
	dictScript := `return { '北京': 500, '上海': 780 };`
	res3, err := eng.Execute(context.Background(), dictScript, nil)
	if err != nil || len(res3.QueryResult.Rows) != 1 {
		t.Fatalf("dictionary object failed: %v", err)
	}

	// 4. 纯标量（JSON 往返后统一为 float64）
	scalarScript := `return 99999;`
	res4, err := eng.Execute(context.Background(), scalarScript, nil)
	if err != nil || len(res4.QueryResult.Rows) != 1 || fmt.Sprintf("%v", res4.QueryResult.Rows[0]["value"]) != "99999" {
		t.Fatalf("scalar number failed: %v, val=%v", err, res4.QueryResult.Rows[0]["value"])
	}
}

func TestScriptEngine_ReturnObjectForms(t *testing.T) {
	eng := NewEngine()

	// 1. IIFE 顶层 return 单记录对象 → 1 行 + 字段自动推断
	res1, err := eng.Execute(context.Background(),
		`return { title: '总销售额', value: 12800, yoy: 0.23 };`, nil)
	if err != nil {
		t.Fatalf("single object failed: %v", err)
	}
	if len(res1.QueryResult.Rows) != 1 || res1.QueryResult.Rows[0]["title"] != "总销售额" {
		t.Fatalf("unexpected rows: %v", res1.QueryResult.Rows)
	}
	if len(res1.QueryResult.Columns) != 3 {
		t.Errorf("expected 3 inferred columns, got %d", len(res1.QueryResult.Columns))
	}

	// 2. main() 返回对象
	res2, err := eng.Execute(context.Background(), `
		function main(params) {
			return { target: Number(params.target || 100), actual: 128 };
		}
	`, map[string]any{"target": 200})
	if err != nil {
		t.Fatalf("main returning object failed: %v", err)
	}
	if len(res2.QueryResult.Rows) != 1 || fmt.Sprintf("%v", res2.QueryResult.Rows[0]["target"]) != "200" {
		t.Fatalf("unexpected rows: %v", res2.QueryResult.Rows)
	}

	// 3. { columns, rows } 标准结构对象直通
	res3, err := eng.Execute(context.Background(), `
		return {
			columns: [{ name: 'month', dataType: 'STRING' }, { name: 'amount', dataType: 'NUMBER' }],
			rows: [{ month: '1月', amount: 100 }, { month: '2月', amount: 200 }]
		};
	`, nil)
	if err != nil {
		t.Fatalf("standard structure failed: %v", err)
	}
	if len(res3.QueryResult.Columns) != 2 || len(res3.QueryResult.Rows) != 2 {
		t.Fatalf("unexpected standard result: %+v", res3.QueryResult)
	}
	if res3.QueryResult.Columns[1].DataType != "NUMBER" {
		t.Errorf("expected NUMBER dataType, got %s", res3.QueryResult.Columns[1].DataType)
	}
}

// TestScriptEngine_ExecutionSemantics 锁定包装语义修复（评审 P1）：
// 顶层 return 精确判定、末尾表达式完成值、无返回值报错、main 自调用不重复执行。
func TestScriptEngine_ExecutionSemantics(t *testing.T) {
	eng := NewEngine()

	// 1. 仅嵌套函数含 return + 顶层表达式结尾：完成值必须保留（旧实现静默返回空）
	r1, err := eng.Execute(context.Background(), "function add(a, b) { return a + b }\nadd(1, 2)", nil)
	if err != nil {
		t.Fatalf("trailing expression case failed: %v", err)
	}
	if len(r1.QueryResult.Rows) != 1 || fmt.Sprintf("%v", r1.QueryResult.Rows[0]["value"]) != "3" {
		t.Fatalf("expected scalar row 3, got %v", r1.QueryResult.Rows)
	}

	// 2. 注释中出现 "return" 字样不应触发包装，对象完成值直接返回
	r2, err := eng.Execute(context.Background(), "// 这个脚本不 return 任何东西\n({ x: 42 })", nil)
	if err != nil {
		t.Fatalf("comment mention case failed: %v", err)
	}
	if len(r2.QueryResult.Rows) != 1 || fmt.Sprintf("%v", r2.QueryResult.Rows[0]["x"]) != "42" {
		t.Fatalf("expected single object row, got %v", r2.QueryResult.Rows)
	}

	// 3. 字符串字面量含 "return " 不误伤
	r3, err := eng.Execute(context.Background(), "const s = 'please return home';\n({ v: s.length })", nil)
	if err != nil {
		t.Fatalf("string literal case failed: %v", err)
	}
	if len(r3.QueryResult.Rows) != 1 || fmt.Sprintf("%v", r3.QueryResult.Rows[0]["v"]) != "18" {
		t.Fatalf("expected v=18, got %v", r3.QueryResult.Rows)
	}

	// 4. 无任何输出：明确报错而非静默空集
	_, err = eng.Execute(context.Background(), "console.log('只打了日志')", nil)
	if err == nil || !strings.Contains(err.Error(), "脚本未返回数据") {
		t.Fatalf("expected no-data error, got %v", err)
	}

	// 5. 用户已自行调用 main：不得重复追加调用（以日志条数验证只执行一次）
	r5, err := eng.Execute(context.Background(), `
		function main(p) { console.log('once'); return { v: 1 }; }
		main(params);
	`, nil)
	if err != nil {
		t.Fatalf("self-called main failed: %v", err)
	}
	if len(r5.Logs) != 1 {
		t.Errorf("expected main called once, logs=%v", r5.Logs)
	}
	if len(r5.QueryResult.Rows) != 1 {
		t.Errorf("expected 1 row, got %v", r5.QueryResult.Rows)
	}

	// 6. return 嵌套在深层函数/箭头函数中：不算顶层，不包装
	r6, err := eng.Execute(context.Background(), `
		const mapper = (x) => { return x * 2 };
		({ double: mapper(21) })
	`, nil)
	if err != nil {
		t.Fatalf("arrow nested return case failed: %v", err)
	}
	if len(r6.QueryResult.Rows) != 1 || fmt.Sprintf("%v", r6.QueryResult.Rows[0]["double"]) != "42" {
		t.Fatalf("expected double=42, got %v", r6.QueryResult.Rows)
	}

	// 7. 真语法错误：报出可诊断的解析异常（回退路径下由 RunString 兜底报出）
	_, err = eng.Execute(context.Background(), "return { oops(", nil)
	if err == nil {
		t.Fatal("expected syntax error")
	}
	if !strings.Contains(err.Error(), "脚本执行异常") {
		t.Errorf("expected diagnosable error, got %v", err)
	}
}

// TestScriptEngine_NestedObjectFlatten 嵌套对象扁平化为点路径叶列（jsonPath 绑定基础）。
func TestScriptEngine_NestedObjectFlatten(t *testing.T) {
	eng := NewEngine()

	// 1. 用户场景：对象套对象 → 点路径叶列，值为标量
	res, err := eng.Execute(context.Background(), `
		function rnd(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
		return {
			start: { metric: 'Stars 关注度', count: rnd(1, 100) },
			forks: { metric: 'Forks 衍生分支', count: rnd(1, 100) },
			issues: { metric: 'Open Issues 待办', count: rnd(1, 100) }
		};
	`, nil)
	if err != nil {
		t.Fatalf("nested object failed: %v", err)
	}
	if len(res.QueryResult.Rows) != 1 {
		t.Fatalf("expected 1 row, got %d", len(res.QueryResult.Rows))
	}
	row := res.QueryResult.Rows[0]
	for _, key := range []string{"start.metric", "start.count", "forks.metric", "forks.count", "issues.metric", "issues.count"} {
		if _, ok := row[key]; !ok {
			t.Errorf("expected flattened leaf key %q, row=%v", key, row)
		}
	}
	colByName := map[string]string{}
	for _, c := range res.QueryResult.Columns {
		colByName[c.Name] = c.DataType
	}
	if colByName["start.count"] != "NUMBER" || colByName["start.metric"] != "STRING" {
		t.Errorf("expected NUMBER/STRING leaf types, got %+v", res.QueryResult.Columns)
	}

	// 2. 深层嵌套 a.b.c
	res2, err := eng.Execute(context.Background(), `return { a: { b: { c: 7 } } };`, nil)
	if err != nil || fmt.Sprintf("%v", res2.QueryResult.Rows[0]["a.b.c"]) != "7" {
		t.Fatalf("deep nesting failed: %v, row=%v", err, res2.QueryResult.Rows)
	}

	// 3. 数组保留为 ARRAY 叶值（前端 JSON 展示）
	res3, err := eng.Execute(context.Background(), `return { months: ['1月', '2月'], total: 300 };`, nil)
	if err != nil {
		t.Fatalf("array leaf failed: %v", err)
	}
	types := map[string]string{}
	for _, c := range res3.QueryResult.Columns {
		types[c.Name] = c.DataType
	}
	if types["months"] != "ARRAY" || types["total"] != "NUMBER" {
		t.Errorf("expected months=ARRAY total=NUMBER, got %+v", res3.QueryResult.Columns)
	}

	// 4. 对象数组中的嵌套元素同样扁平化
	res4, err := eng.Execute(context.Background(), `
		return [{ id: 1, meta: { city: '北京' } }, { id: 2, meta: { city: '上海' } }];
	`, nil)
	if err != nil {
		t.Fatalf("nested array-of-objects failed: %v", err)
	}
	if fmt.Sprintf("%v", res4.QueryResult.Rows[0]["meta.city"]) != "北京" ||
		fmt.Sprintf("%v", res4.QueryResult.Rows[1]["meta.city"]) != "上海" {
		t.Errorf("expected meta.city leaves, got %v", res4.QueryResult.Rows)
	}

	// 5. 标准 { columns, rows } 结构（显式声明列）不被展开
	res5, err := eng.Execute(context.Background(), `
		return { columns: [{ name: 'payload', dataType: 'STRING' }], rows: [{ payload: { keep: 'nested' } }] };
	`, nil)
	if err != nil {
		t.Fatalf("standard structure failed: %v", err)
	}
	if len(res5.QueryResult.Columns) != 1 || res5.QueryResult.Columns[0].Name != "payload" {
		t.Errorf("declared columns must be preserved, got %+v", res5.QueryResult.Columns)
	}
	if _, ok := res5.QueryResult.Rows[0]["payload"].(map[string]any); !ok {
		t.Errorf("declared-structure rows must stay nested, got %T", res5.QueryResult.Rows[0]["payload"])
	}
}

func TestScriptEngine_DBQuery(t *testing.T) {
	t.Run("查询数据库并加工对象返回", func(t *testing.T) {
		eng := NewEngine()
		eng.SetDBQuery(func(_ context.Context, dsID uint, sqlText string, params map[string]any) (*driver.QueryResult, error) {
			if dsID != 7 {
				t.Errorf("expected dsID 7, got %d", dsID)
			}
			// 引擎层不做参数绑定，:name 原样透传给 service 层钩子处理
			if !strings.Contains(sqlText, "year = :year") {
				t.Errorf("expected raw named param, got: %s", sqlText)
			}
			if fmt.Sprintf("%v", params["year"]) != "2026" {
				t.Errorf("expected param year=2026, got %v", params)
			}
			return &driver.QueryResult{
				Columns: []driver.Column{{Name: "month", DataType: "STRING"}, {Name: "amount", DataType: "NUMBER"}},
				Rows: []map[string]any{
					{"month": "1月", "amount": float64(100)},
					{"month": "2月", "amount": float64(200)},
				},
				Total:     2,
				Truncated: true,
			}, nil
		})

		res, err := eng.Execute(context.Background(), `
			const r = db.query(7, 'SELECT month, amount FROM sales WHERE year = :year', { year: 2026 });
			console.log('rows =', r.total);
			return {
				totalAmount: r.rows.reduce((s, row) => s + row.amount, 0),
				months: r.rows.map((row) => row.month),
				capped: r.truncated
			};
		`, nil)
		if err != nil {
			t.Fatalf("db.query script failed: %v", err)
		}
		if len(res.QueryResult.Rows) != 1 {
			t.Fatalf("expected 1 merged row, got %d", len(res.QueryResult.Rows))
		}
		row := res.QueryResult.Rows[0]
		if fmt.Sprintf("%v", row["totalAmount"]) != "300" {
			t.Errorf("expected totalAmount 300, got %v", row["totalAmount"])
		}
		if row["capped"] != true {
			t.Errorf("expected truncated flag visible to script, got %v", row["capped"])
		}
		if res.QueryResult.Rows[0]["months"] == nil {
			t.Errorf("expected months array, got %v", row["months"])
		}
		if len(res.Logs) != 1 || res.Logs[0] != "rows = 2" {
			t.Errorf("logs mismatch: %v", res.Logs)
		}
	})

	t.Run("直接返回查询结果对象", func(t *testing.T) {
		eng := NewEngine()
		eng.SetDBQuery(func(context.Context, uint, string, map[string]any) (*driver.QueryResult, error) {
			return &driver.QueryResult{
				Columns: []driver.Column{{Name: "city", DataType: "STRING"}, {Name: "value", DataType: "NUMBER"}},
				Rows: []map[string]any{
					{"city": "北京", "value": float64(500)},
				},
				Total: 1,
			}, nil
		})
		res, err := eng.Execute(context.Background(), `return db.query(2, 'SELECT city, value FROM t');`, nil)
		if err != nil {
			t.Fatalf("return raw db result failed: %v", err)
		}
		if len(res.QueryResult.Rows) != 1 || res.QueryResult.Rows[0]["city"] != "北京" {
			t.Fatalf("unexpected rows: %v", res.QueryResult.Rows)
		}
		if len(res.QueryResult.Columns) != 2 || res.QueryResult.Columns[0].Name != "city" {
			t.Fatalf("expected declared columns passthrough, got %+v", res.QueryResult.Columns)
		}
	})

	t.Run("未启用时明确报错", func(t *testing.T) {
		eng := NewEngine()
		_, err := eng.Execute(context.Background(), `return db.query(1, 'SELECT 1');`, nil)
		if err == nil || !strings.Contains(err.Error(), "db.query 未启用") {
			t.Fatalf("expected disabled error, got %v", err)
		}
	})

	t.Run("非法入参被拒绝", func(t *testing.T) {
		eng := NewEngine()
		eng.SetDBQuery(func(context.Context, uint, string, map[string]any) (*driver.QueryResult, error) {
			t.Error("should not reach hook")
			return nil, nil
		})
		if _, err := eng.Execute(context.Background(), `return db.query(0, 'SELECT 1');`, nil); err == nil {
			t.Error("expected invalid dsID error")
		}
		if _, err := eng.Execute(context.Background(), `return db.query(2.9, 'SELECT 1');`, nil); err == nil {
			t.Error("expected non-integer dsID rejection")
		}
		if _, err := eng.Execute(context.Background(), `return db.query(1, '');`, nil); err == nil {
			t.Error("expected empty SQL error")
		}
	})

	t.Run("钩子错误透出", func(t *testing.T) {
		eng := NewEngine()
		eng.SetDBQuery(func(context.Context, uint, string, map[string]any) (*driver.QueryResult, error) {
			return nil, errors.New("B0511: 仅允许 SELECT")
		})
		_, err := eng.Execute(context.Background(), `return db.query(2, 'DROP TABLE x');`, nil)
		if err == nil || !strings.Contains(err.Error(), "仅允许 SELECT") {
			t.Fatalf("expected hook error passthrough, got %v", err)
		}
	})
}
