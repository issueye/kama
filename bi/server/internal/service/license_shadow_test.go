package service

import (
	"testing"

	"kama/backend/pkg/license"
	"kama/backend/pkg/quota"
)

func shadowRegistry() *quota.Registry {
	return &quota.Registry{
		System: "bi",
		Editions: map[string]quota.Edition{
			"professional": {Name: "专业版", Quotas: map[string]int{"screen": 50, "member": 20}},
		},
		QuotaDefs: map[string]quota.QuotaDef{"screen": {}, "member": {}},
	}
}

func TestQuotaShadowDiff(t *testing.T) {
	reg := shadowRegistry()

	// 默认表单签发（quotas 留空跟随预设）：两键当前不限，合并后有限。
	diff := quotaShadowDiff(&license.Payload{Edition: "professional"}, reg)
	if len(diff) != 2 {
		t.Fatalf("留空配额 diff = %v，期望 2 键", diff)
	}

	// 显式覆盖全部键：无差异。
	diff = quotaShadowDiff(&license.Payload{
		Edition: "professional",
		Quotas:  map[string]int{"screen": 10, "member": -1},
	}, reg)
	if diff != nil {
		t.Fatalf("全覆盖 diff = %v，期望 nil", diff)
	}

	// 未知键与未知版本分别标记。
	diff = quotaShadowDiff(&license.Payload{
		Edition: "professional",
		Quotas:  map[string]int{"screen": 10, "member": 20, "bogus": 1},
	}, reg)
	if _, ok := diff["bogus"]; !ok {
		t.Fatalf("未知键未标记: %v", diff)
	}
	diff = quotaShadowDiff(&license.Payload{Edition: "nope"}, reg)
	if _, ok := diff["edition"]; !ok {
		t.Fatalf("未知版本未标记: %v", diff)
	}
	if quotaShadowDiff(nil, reg) != nil || quotaShadowDiff(&license.Payload{}, nil) != nil {
		t.Fatalf("nil 入参应返回 nil")
	}
}
