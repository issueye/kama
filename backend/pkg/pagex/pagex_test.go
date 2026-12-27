package pagex

import (
	"encoding/json"
	"testing"
)

func TestNormalize(t *testing.T) {
	cases := []struct {
		in       Page
		wantPage int
		wantSize int
	}{
		{Page{}, 1, DefaultPageSize},
		{Page{Page: -3, PageSize: 0}, 1, DefaultPageSize},
		{Page{Page: 2, PageSize: 5000}, 2, MaxPageSize},
		{Page{Page: 1, PageSize: 200}, 1, 200},
		{Page{Page: 4, PageSize: 7}, 4, 7},
	}
	for _, c := range cases {
		got := c.in
		got.Normalize()
		if got.Page != c.wantPage || got.PageSize != c.wantSize {
			t.Errorf("%+v 规范化后 = page %d size %d，应为 %d/%d", c.in, got.Page, got.PageSize, c.wantPage, c.wantSize)
		}
	}
}

func TestOffset(t *testing.T) {
	p := Page{Page: 3, PageSize: 20}
	p.Normalize()
	if p.Offset() != 40 {
		t.Errorf("Offset() = %d，应为 40", p.Offset())
	}
}

func TestOrder(t *testing.T) {
	cases := map[string]string{
		"createdAt:desc": "created_at desc",
		"createdAt":      "created_at asc",
		"username:ASC":   "username asc",
		"":               "",
		"a;DROP TABLE x": "",
		"createdAt:bad":  "",
		"side:asc:extra": "",
		"_internal:desc": "_internal desc",
	}
	for sort, want := range cases {
		p := Page{Sort: sort}
		if got := p.Order(); got != want {
			t.Errorf("Order(%q) = %q，应为 %q", sort, got, want)
		}
	}
}

func TestSnakeCase(t *testing.T) {
	cases := map[string]string{
		"createdAt":     "created_at",
		"lastLoginAt":   "last_login_at",
		"datasource_id": "datasource_id",
		"status":        "status",
	}
	for in, want := range cases {
		if got := SnakeCase(in); got != want {
			t.Errorf("SnakeCase(%q) = %q，应为 %q", in, got, want)
		}
	}
}

func TestPageResultJSON(t *testing.T) {
	p := Page{Page: 1, PageSize: 20}
	p.Normalize()

	b, err := json.Marshal(NewPageResult[map[string]any](nil, 0, p))
	if err != nil {
		t.Fatal(err)
	}
	// 空列表必须输出 []，否则前端 list.map 直接崩。
	if string(b) != `{"list":[],"total":0,"page":1,"pageSize":20}` {
		t.Errorf("JSON = %s", b)
	}

	list := []int{1, 2}
	res := NewPageResult(list, 128, p)
	if res.Total != 128 || len(res.List) != 2 {
		t.Errorf("NewPageResult = %+v", res)
	}
}
