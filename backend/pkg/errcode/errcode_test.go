package errcode

import "testing"

// 契约守卫：通用码表的 HTTP 状态与默认消息不可悄悄漂移；
// 各服务领域码在工程内 bizcode 中自行守卫。
func TestCommonCodes(t *testing.T) {
	want := map[string]int{
		"00000": 200,
		"A0100": 400, "A0211": 400, "A0212": 400, "A0411": 400,
		"A0200": 401, "A0210": 401, "A0213": 401,
		"A0214": 429, "A0450": 429,
		"A0300": 403, "A0301": 403,
		"A0400": 404,
		"A0420": 409, "A0421": 409, "A0422": 409, "A0430": 409, "A0431": 409, "A0440": 409,
		"B0100": 500,
	}
	all := []Code{
		OK,
		A0100, A0211, A0212, A0411,
		A0200, A0210, A0213,
		A0214, A0450,
		A0300, A0301,
		A0400,
		A0420, A0421, A0422, A0430, A0431, A0440,
		B0100,
	}
	if len(all) != len(want) {
		t.Fatalf("通用错误码数量 = %d，应为 %d", len(all), len(want))
	}
	seen := map[string]bool{}
	for _, c := range all {
		http, ok := want[c.Code]
		if !ok {
			t.Fatalf("错误码 %s 不在通用码表中", c.Code)
		}
		if seen[c.Code] {
			t.Fatalf("错误码 %s 重复定义", c.Code)
		}
		seen[c.Code] = true
		if c.HTTP != http {
			t.Errorf("%s HTTP = %d，应为 %d", c.Code, c.HTTP, http)
		}
		if c.Msg == "" {
			t.Errorf("%s 缺少默认消息", c.Code)
		}
	}
}

func TestBizError(t *testing.T) {
	e := With(A0431, "角色已分配用户", map[string]any{"refCount": 4})
	if e.Status() != 409 {
		t.Errorf("Status() = %d，应为 409", e.Status())
	}
	if e.Error() != "[A0431] 角色已分配用户" {
		t.Errorf("Error() = %q", e.Error())
	}

	cause := New(A0210, WithCause(errText("dial tcp: refused")))
	if cause.Unwrap() == nil {
		t.Fatal("Unwrap() 应返回 Cause")
	}
	if got := New(Code{}).Status(); got != 500 {
		t.Errorf("零值 Code 的 Status() = %d，应回退 500", got)
	}
	if (*BizError)(nil).Error() != "" {
		t.Error("nil BizError 的 Error() 应为空串")
	}
}

type errText string

func (e errText) Error() string { return string(e) }
