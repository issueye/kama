package types

import (
	"encoding/json"
	"testing"
)

func TestValueAndScan(t *testing.T) {
	v, err := JSONRaw(`{"a":1}`).Value()
	if err != nil {
		t.Fatalf("Value: %v", err)
	}
	if s, ok := v.(string); !ok || s != `{"a":1}` {
		t.Errorf("Value = %#v，应为字符串", v)
	}

	var back JSONRaw
	if err := back.Scan([]byte(`{"a":1}`)); err != nil {
		t.Fatalf("Scan([]byte): %v", err)
	}
	if back.String() != `{"a":1}` {
		t.Errorf("Scan 后 = %q", back.String())
	}
	if err := back.Scan(`{"b":2}`); err != nil {
		t.Fatalf("Scan(string): %v", err)
	}
	if err := back.Scan(nil); err != nil {
		t.Fatalf("Scan(nil): %v", err)
	}
	if back != nil {
		t.Errorf("Scan(nil) 后应为 nil，实际 %q", back.String())
	}
	if err := new(JSONRaw).Scan(123); err == nil {
		t.Error("Scan(int) 应报错")
	}
}

// 驱动复用扫描缓冲区时，不复制会导致上一次结果被后续查询覆盖。
func TestScanCopiesBuffer(t *testing.T) {
	buf := []byte(`{"k":"v"}`)
	var j JSONRaw
	if err := j.Scan(buf); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	buf[0] = 'X'
	if j.String() != `{"k":"v"}` {
		t.Errorf("缓冲区被共享: %q", j.String())
	}
}

// 空值落库为 "{}" 而非 NULL：NOT NULL 文本列不会因为未设置而报错。
func TestEmptyValueIsBraces(t *testing.T) {
	for _, j := range []JSONRaw{nil, {}} {
		v, err := j.Value()
		if err != nil {
			t.Fatalf("Value(%q): %v", j.String(), err)
		}
		if s, ok := v.(string); !ok || s != "{}" {
			t.Errorf("空值应落库为 \"{}\"，实际 %#v", v)
		}
	}
	if _, err := JSONRaw(`{oops`).Value(); err == nil {
		t.Error("非法 JSON 应报错")
	}
}

func TestJSONMarshalUnmarshal(t *testing.T) {
	type payload struct {
		Option JSONRaw `json:"option"`
		Cfg    JSONRaw `json:"dataConfig"`
	}

	b, err := json.Marshal(payload{Option: JSONRaw(`{"a":1}`)})
	if err != nil {
		t.Fatalf("Marshal: %v", err)
	}
	if string(b) != `{"option":{"a":1},"dataConfig":null}` {
		t.Errorf("Marshal 结果 = %s，应内嵌原始 JSON 且 nil 输出 null", b)
	}

	var got payload
	if err := json.Unmarshal([]byte(`{"option":{"kind":"dataset","n":[1,2]}}`), &got); err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}
	if got.Option.String() != `{"kind":"dataset","n":[1,2]}` {
		t.Errorf("Unmarshal 后 = %q", got.Option.String())
	}
	if got.Cfg != nil {
		t.Errorf("缺失键应为 nil，实际 %q", got.Cfg.String())
	}
	if err := json.Unmarshal([]byte(`{"option":123oops}`), &got); err == nil {
		t.Error("非法 JSON 应报错")
	}
}

func TestToMapAndIsEmpty(t *testing.T) {
	if m := JSONRaw(`{"x":1}`).ToMap(); m["x"] != float64(1) {
		t.Errorf("ToMap = %v", m)
	}
	if JSONRaw(`[1,2]`).ToMap() != nil {
		t.Error("数组 ToMap 应返回 nil")
	}

	empty := []JSONRaw{nil, {}, JSONRaw("null"), JSONRaw("{}"), JSONRaw("[]"), JSONRaw(`""`)}
	for _, s := range empty {
		if !s.IsEmpty() {
			t.Errorf("%q 应判定为空", s.String())
		}
	}
	if JSONRaw(`{"a":1}`).IsEmpty() {
		t.Error(`{"a":1} 不应为空`)
	}
	if (JSONRaw{}).GormDataType() != "text" {
		t.Error("GormDataType 应为 text")
	}
}
