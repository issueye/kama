package idd

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestNewIsUUIDv4(t *testing.T) {
	for i := 0; i < 100; i++ {
		id := New()
		u, err := uuid.Parse(id)
		if err != nil {
			t.Fatalf("New() = %q 不是合法 UUID: %v", id, err)
		}
		if u.Version() != 4 {
			t.Fatalf("New() = %q 版本 = %d，应为 v4", id, u.Version())
		}
	}
}

func TestNewSortableShape(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 1000; i++ {
		id := NewSortable()
		if seen[id] {
			t.Fatalf("NewSortable() 重复: %q", id)
		}
		seen[id] = true
		// 时间戳 hex（约 11-12 位）+ 4 字节随机 hex，恒为小写十六进制。
		if len(id) < 14 || strings.Trim(id, "0123456789abcdef") != "" {
			t.Fatalf("NewSortable() = %q 不是合法十六进制形态", id)
		}
	}
}

func TestTemp(t *testing.T) {
	id := Temp("w")
	if len(id) != len("w-")+8 || strings.Trim(id[2:], "0123456789abcdef") != "" {
		t.Fatalf("Temp(\"w\") = %q，应为 w-xxxxxxxx 形态", id)
	}
	if Temp("") == Temp("") {
		t.Fatal("Temp 应保证唯一性")
	}
	if got := Temp(""); strings.Contains(got, "-") {
		t.Errorf("Temp(\"\") 不应带前缀分隔符: %q", got)
	}
}
