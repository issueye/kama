package service

import (
	"context"
	"encoding/base64"
	"strings"
	"testing"

	"kama/backend/pkg/license"
)

// P1-1 配额预设合并验收：默认表单专业版生效配额=预设、覆盖/-1/缺失三类、
// 0 非法、未知版本拒绝、影子开关回滚旧行为。

func TestMergeQuotasPresetAndOverride(t *testing.T) {
	reg := shadowRegistry()

	// 默认表单签发（quotas 留空）：生效配额 = 专业版预设，逐键相等。
	merged, err := mergeQuotas(&license.Payload{Edition: "professional"}, reg)
	if err != nil {
		t.Fatalf("合并失败: %v", err)
	}
	want := map[string]int{"screen": 50, "member": 20, "dataset": 50}
	if len(merged) != len(want) {
		t.Fatalf("合并结果 = %v，期望 %v", merged, want)
	}
	for k, v := range want {
		if merged[k] != v {
			t.Errorf("配额 %s = %d，期望预设 %d", k, merged[k], v)
		}
	}

	// 覆盖值逐键生效，未覆盖键仍跟随预设；-1 为无限覆盖。
	merged, err = mergeQuotas(&license.Payload{
		Edition: "professional",
		Quotas:  map[string]int{"screen": 10, "member": -1},
	}, reg)
	if err != nil {
		t.Fatalf("合并失败: %v", err)
	}
	if merged["screen"] != 10 || merged["member"] != -1 || merged["dataset"] != 50 {
		t.Errorf("覆盖合并 = %v，期望 screen=10 member=-1 dataset=50(预设)", merged)
	}

	// 未知配额键丢弃，不授予额度、不进生效配额。
	merged, err = mergeQuotas(&license.Payload{
		Edition: "professional",
		Quotas:  map[string]int{"bogus": 999},
	}, reg)
	if err != nil {
		t.Fatalf("合并失败: %v", err)
	}
	if _, ok := merged["bogus"]; ok {
		t.Errorf("未知键不应进入生效配额: %v", merged)
	}
}

func TestMergeQuotasRejects(t *testing.T) {
	reg := shadowRegistry()
	if _, err := mergeQuotas(&license.Payload{Edition: "nope"}, reg); err == nil {
		t.Errorf("未知版本应拒绝")
	}
	if _, err := mergeQuotas(&license.Payload{
		Edition: "professional", Quotas: map[string]int{"screen": 0},
	}, reg); err == nil {
		t.Errorf("配额 0 非法，应拒绝（与签发端一致）")
	}
	if _, err := mergeQuotas(&license.Payload{
		Edition: "professional", Quotas: map[string]int{"screen": -2},
	}, reg); err == nil {
		t.Errorf("配额小于 -1 非法，应拒绝")
	}
	if _, err := mergeQuotas(&license.Payload{Edition: "professional"}, nil); err == nil {
		t.Errorf("注册表缺失应拒绝（fail-closed），不得退化为不限")
	}
}

func TestLicenseServiceMergedStatusAndImport(t *testing.T) {
	f := newLicenseFixture(t)
	ctx := context.Background()

	// 默认表单专业版（无 quotas）：状态配额 = 预设。
	token := f.sign(t, &license.Payload{System: "bi"})
	st, err := f.svc.Import(ctx, token, "admin", "")
	if err != nil {
		t.Fatalf("导入失败: %v", err)
	}
	if !st.Valid || st.Quotas["screen"] != 50 || st.Quotas["member"] != 20 || st.Quotas["dataset"] != 50 {
		t.Fatalf("默认专业版生效配额应为预设: %+v", st.Quotas)
	}

	// 未知版本：导入即拒绝，不落库。
	bad := f.sign(t, &license.Payload{System: "bi", Edition: "nope", LicenseID: "LIC-BAD"})
	if _, err := f.svc.Import(ctx, bad, "admin", ""); err == nil || !strings.Contains(err.Error(), "不在注册文件") {
		t.Errorf("未知版本导入应拒绝，实际 %v", err)
	}

	// 配额 0：验签结构校验即拒绝（与签发端一致）。
	zero := f.sign(t, &license.Payload{System: "bi", LicenseID: "LIC-ZERO", Quotas: map[string]int{"screen": 0}})
	if _, err := f.svc.Import(ctx, zero, "admin", ""); err == nil {
		t.Errorf("配额 0 导入应拒绝")
	}
}

func TestLicenseServiceQuotaShadowRollback(t *testing.T) {
	f := newLicenseFixture(t)
	// 同一存储与公钥，影子模式服务：旧行为回滚。
	shadowSvc := NewLicenseService(f.store, base64.StdEncoding.EncodeToString(f.pub), "bi", nil, shadowRegistry(), true, false)
	ctx := context.Background()

	token := f.sign(t, &license.Payload{System: "bi", Quotas: map[string]int{"screen": 2}})
	st, err := shadowSvc.Import(ctx, token, "admin", "")
	if err != nil {
		t.Fatalf("影子模式导入失败: %v", err)
	}
	if len(st.Quotas) != 1 || st.Quotas["screen"] != 2 {
		t.Fatalf("影子模式状态配额应为载荷原样: %+v", st.Quotas)
	}
	// 缺失键不限（旧行为），覆盖键仍生效。
	if err := shadowSvc.CheckQuota(ctx, "dataset", 100000); err != nil {
		t.Errorf("影子模式缺失键应放行: %v", err)
	}
	if err := shadowSvc.CheckQuota(ctx, "screen", 2); err == nil || !strings.Contains(err.Error(), "B0540") {
		t.Errorf("影子模式覆盖键达上限应 B0540，实际 %v", err)
	}
}
