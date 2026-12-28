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
			"professional": {
				Name:     "专业版",
				Quotas:   map[string]int{"screen": 50, "member": 20, "dataset": 50},
				Features: []string{"script_engine", "screen_export"},
			},
			"free": {Name: "免费版", Quotas: map[string]int{"screen": 5, "member": 3, "dataset": 5}},
		},
		QuotaDefs:   map[string]quota.QuotaDef{"screen": {}, "member": {}, "dataset": {}},
		FeatureDefs: map[string]quota.FeatureDef{"script_engine": {}, "screen_export": {}},
	}
}

func TestQuotaShadowDiff(t *testing.T) {
	reg := shadowRegistry()

	// 默认表单签发（quotas 留空跟随预设）：三键当前不限，合并后有限。
	diff := quotaShadowDiff(&license.Payload{Edition: "professional"}, reg)
	if len(diff) != 3 {
		t.Fatalf("留空配额 diff = %v，期望 3 键", diff)
	}

	// 显式覆盖全部键：无差异。
	diff = quotaShadowDiff(&license.Payload{
		Edition: "professional",
		Quotas:  map[string]int{"screen": 10, "member": -1, "dataset": 50},
	}, reg)
	if diff != nil {
		t.Fatalf("全覆盖 diff = %v，期望 nil", diff)
	}

	// 未知键与未知版本分别标记。
	diff = quotaShadowDiff(&license.Payload{
		Edition: "professional",
		Quotas:  map[string]int{"screen": 10, "member": 20, "dataset": 50, "bogus": 1},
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
