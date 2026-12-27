package driver

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"kama/backend/pkg/errcode"
)

// bizCode 从 error 里取业务码；非 BizError 返回空串。
func bizCode(t *testing.T, err error) string {
	t.Helper()
	if err == nil {
		return ""
	}
	var e *errcode.BizError
	if !errors.As(err, &e) {
		t.Fatalf("期望 *errcode.BizError，实际 %T: %v", err, err)
	}
	return e.Code.Code
}

// TestGuard 逐条落地 DOC-02 §5.5 的必测用例（1~9），外加任务要求的补充场景。
func TestGuard(t *testing.T) {
	cases := []struct {
		name string
		sql  string
		want string // "" 表示放行；否则为期望业务码
	}{
		// 必测 1
		{"用例1-裸SELECT放行", "SELECT 1", ""},
		// 必测 2
		{"用例2-首尾空白与末尾分号", "  select a from t ;", ""},
		// 必测 3
		{"用例3-多语句拦截", "SELECT 1; DROP TABLE t", "B0511"},
		// 必测 4
		{"用例4-WITH CTE放行", "WITH x AS (SELECT 1) SELECT * FROM x", ""},
		// 必测 5
		{"用例5-UPDATE拦截", "UPDATE t SET a=1", "B0511"},
		// 必测 6
		{"用例6-字符串里的--不是注释", "SELECT '--not-a-comment'", ""},
		// 必测 7
		{"用例7-块注释里的分号不误判", "SELECT 1 /* ; DROP */ ", ""},
		// 必测 8
		{"用例8-INTO OUTFILE拦截", "select 1 into outfile '/tmp/x'", "B0511"},
		// 必测 9
		{"用例9-xp_cmdshell拦截", "exec xp_cmdshell 'dir'", "B0511"},
		// 任务补充：注释藏在写操作之前，必须先剥注释再判定
		{"补充-注释掩护DELETE", "/*comment*/ DELETE FROM t", "B0511"},
		{"补充-行尾注释", "SELECT * FROM t --", ""},
		{"补充-分号只在字符串内", "SELECT ';' AS sep", ""},
		{"补充-空SQL", "   ;  ", "B0510"},
		{"补充-纯注释即空句", "-- nothing", "B0510"},
		{"补充-词边界不误伤", "SELECT id FROM select_tbl", ""},
		{"补充-v_前缀拦截", "SELECT * FROM v$session", "B0511"},
		{"补充-sysobjects拦截", "SELECT * FROM sysobjects", "B0511"},
		{"补充-sp_前缀拦截", "SELECT * FROM t WHERE a = sp_executesql", "B0511"},
		{"补充-TRUNCATE拦截", "SELECT * FROM t UNION TRUNCATE x", "B0511"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := Guard(c.sql)
			if code := bizCode(t, err); code != c.want {
				t.Fatalf("Guard(%q) code=%q err=%v, want %q", c.sql, code, err, c.want)
			}
			if c.want == "" && got == "" {
				t.Fatalf("放行时应返回清洗后的 SQL")
			}
		})
	}
}

// TestGuardPassReturnsSQL 断言放行返回去尾分号的可执行语句。
func TestGuardPassReturnsSQL(t *testing.T) {
	got, err := Guard("  SELECT a FROM t ;  ")
	if err != nil {
		t.Fatalf("应放行: %v", err)
	}
	if got != "SELECT a FROM t" {
		t.Fatalf("返回值 = %q, want %q", got, "SELECT a FROM t")
	}
}

// TestBindParams 落地必测用例 10（缺必填 → B0512 + missing）与 11（占位符绑定不拼接）。
func TestBindParams(t *testing.T) {
	declared := []DatasetParam{{Name: "year", Label: "年份", Required: true}}

	t.Run("用例10-必填缺失返回B0512且data.missing", func(t *testing.T) {
		_, _, err := BindParams("SELECT * FROM t WHERE year = :year", declared, map[string]any{})
		if code := bizCode(t, err); code != "B0512" {
			t.Fatalf("code=%q want B0512", code)
		}
		var e *errcode.BizError
		if !errors.As(err, &e) {
			t.Fatal("应为 BizError")
		}
		data, ok := e.Data.(map[string]any)
		if !ok {
			t.Fatalf("data 类型 = %T", e.Data)
		}
		raw, _ := json.Marshal(data["missing"])
		if string(raw) != `["year"]` {
			t.Fatalf("missing = %s, want [\"year\"]", raw)
		}
	})

	t.Run("用例11-值只进占位符不做拼接", func(t *testing.T) {
		bound, args, err := BindParams("SELECT * FROM t WHERE a = :x OR 1=1",
			[]DatasetParam{{Name: "x", Required: true}}, map[string]any{"x": "evil'--"})
		if err != nil {
			t.Fatalf("应放行: %v", err)
		}
		if !strings.Contains(bound, "?") || strings.Contains(bound, ":x") {
			t.Fatalf("bound=%q 应把 :x 转成 ?", bound)
		}
		if strings.Contains(bound, "evil") {
			t.Fatalf("bound=%q 不得包含参数值（禁止拼接）", bound)
		}
		if len(args) != 1 || args[0] != "evil'--" {
			t.Fatalf("args = %#v", args)
		}
	})

	t.Run("默认值回填", func(t *testing.T) {
		bound, args, err := BindParams("SELECT 1 WHERE y = :year",
			[]DatasetParam{{Name: "year", DefaultValue: "2026", Required: true}}, nil)
		if err != nil {
			t.Fatalf("默认值应视为已提供: %v", err)
		}
		if len(args) != 1 || args[0] != "2026" || !strings.Contains(bound, "?") {
			t.Fatalf("bound=%q args=%#v", bound, args)
		}
	})

	t.Run("同名占位符多次出现按序绑定", func(t *testing.T) {
		_, args, err := BindParams("SELECT * FROM t WHERE a=:x OR b=:x",
			[]DatasetParam{{Name: "x"}}, map[string]any{"x": 7})
		if err != nil || len(args) != 2 {
			t.Fatalf("args=%#v err=%v", args, err)
		}
	})

	t.Run("未声明参数返回A0100", func(t *testing.T) {
		_, _, err := BindParams("SELECT * FROM t WHERE a = :nope", nil, nil)
		if code := bizCode(t, err); code != "A0100" {
			t.Fatalf("code=%q want A0100", code)
		}
	})

	t.Run("字符串与双冒号不误判为占位符", func(t *testing.T) {
		bound, args, err := BindParams("SELECT '10:30' AS c, a::text FROM t WHERE x = :a",
			[]DatasetParam{{Name: "a"}}, map[string]any{"a": "x"})
		if err != nil {
			t.Fatalf("应放行: %v", err)
		}
		if len(args) != 1 || args[0] != "x" || !strings.Contains(bound, "'10:30'") || !strings.Contains(bound, "::text") {
			t.Fatalf("bound=%q args=%#v", bound, args)
		}
	})

	t.Run("显式null视为缺失", func(t *testing.T) {
		_, _, err := BindParams("SELECT 1 WHERE y = :year", declared, map[string]any{"year": nil})
		if code := bizCode(t, err); code != "B0512" {
			t.Fatalf("code=%q want B0512", code)
		}
	})

	t.Run("注释中的占位符不参与绑定", func(t *testing.T) {
		_, args, err := BindParams("SELECT 1 -- filter :year\n", nil, nil)
		if err != nil {
			t.Fatalf("应放行: %v", err)
		}
		if len(args) != 0 {
			t.Fatalf("args=%#v 应为空", args)
		}
	})
}

func TestParseParams(t *testing.T) {
	if got := ParseParams([]byte(`[{"name":"year","required":true}]`)); len(got) != 1 || got[0].Name != "year" || !got[0].Required {
		t.Fatalf("数组形态解析失败: %#v", got)
	}
	if got := ParseParams([]byte(`{"name":"city"}`)); len(got) != 1 || got[0].Name != "city" {
		t.Fatalf("对象形态兼容失败: %#v", got)
	}
	if got := ParseParams([]byte(`{}`)); got != nil {
		t.Fatalf("空对象应为 nil: %#v", got)
	}
	if got := ParseParams(nil); got != nil {
		t.Fatalf("nil 应为 nil: %#v", got)
	}
}
