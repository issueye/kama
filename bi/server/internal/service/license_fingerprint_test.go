package service

import (
	"context"
	"encoding/base64"
	"net"
	"strings"
	"testing"

	"kama/backend/pkg/license"
)

// 机器指纹校验（P1-3，决策 D1=B 宽限期告警后强制）：
// 默认宽限模式不匹配/空指纹只告警不拒绝；强制模式一律拒绝且导入预检不落库。

const testLocalFP = "0123456789abcdef0123456789abcdef"
const testOtherFP = "fedcba9876543210fedcba9876543210"

// fingerprintFixture 在 licenseFixture 之上注入固定本机指纹与模式开关。
func fingerprintFixture(t *testing.T, enforce bool) *licenseFixture {
	t.Helper()
	f := newLicenseFixture(t)
	f.svc = NewLicenseService(f.store, base64.StdEncoding.EncodeToString(f.pub), "bi", nil, shadowRegistry(), false, enforce)
	f.svc.fingerprintFn = func() string { return testLocalFP }
	return f
}

func TestFingerprintMatchedBothModes(t *testing.T) {
	for _, enforce := range []bool{false, true} {
		f := fingerprintFixture(t, enforce)
		// 大小写不敏感：签发端允许大写 hex。
		token := f.sign(t, &license.Payload{System: "bi", Fingerprints: []string{strings.ToUpper(testLocalFP)}})
		st, err := f.svc.Import(context.Background(), token, "admin", "")
		if err != nil {
			t.Fatalf("enforce=%v 匹配指纹导入失败: %v", enforce, err)
		}
		if !st.Valid || !st.FingerprintMatched || st.FingerprintWarning != "" {
			t.Errorf("enforce=%v 匹配应有效且无告警: %+v", enforce, st)
		}
		wantMode := "grace"
		if enforce {
			wantMode = "enforce"
		}
		if st.FingerprintMode != wantMode || st.Fingerprint != testLocalFP {
			t.Errorf("enforce=%v 模式/本机指纹异常: mode=%q fp=%q", enforce, st.FingerprintMode, st.Fingerprint)
		}
	}
}

func TestFingerprintMismatchGraceWarnsNotReject(t *testing.T) {
	f := fingerprintFixture(t, false)
	token := f.sign(t, &license.Payload{System: "bi", Fingerprints: []string{testOtherFP}})
	st, err := f.svc.Import(context.Background(), token, "admin", "")
	if err != nil {
		t.Fatalf("宽限模式不匹配不应拒绝导入: %v", err)
	}
	if !st.Valid {
		t.Fatalf("宽限模式不匹配授权应仍有效: %+v", st)
	}
	if st.FingerprintMatched || !strings.Contains(st.FingerprintWarning, "不匹配") ||
		!strings.Contains(st.FingerprintWarning, testLocalFP) {
		t.Errorf("宽限告警应明示原因与本机指纹: matched=%v warning=%q", st.FingerprintMatched, st.FingerprintWarning)
	}
	if len(st.LicenseFingerprints) != 1 || st.LicenseFingerprints[0] != testOtherFP {
		t.Errorf("状态应回授权绑定指纹清单: %v", st.LicenseFingerprints)
	}
	// 门禁口径：宽限下 CheckQuota 照常按配额判定，不因指纹拒绝。
	if err := f.svc.CheckQuota(context.Background(), "screen", 0); err != nil {
		t.Errorf("宽限模式不应因指纹拒绝操作: %v", err)
	}
}

func TestFingerprintMismatchEnforceRejects(t *testing.T) {
	f := fingerprintFixture(t, true)
	token := f.sign(t, &license.Payload{System: "bi", Fingerprints: []string{testOtherFP}})
	if _, err := f.svc.Import(context.Background(), token, "admin", ""); err == nil ||
		!strings.Contains(err.Error(), "不匹配") {
		t.Fatalf("强制模式不匹配应拒绝导入，实际 %v", err)
	}
	// 预检拒绝不落库：状态仍为未导入。
	st, err := f.svc.GetStatus(context.Background())
	if err != nil || st.Valid || st.LicenseID != "" {
		t.Errorf("强制拒绝后不应落库: %+v, %v", st, err)
	}

	// 存量场景：宽限期导入的不匹配授权，切强制后（新服务实例同库）状态拒绝。
	grace := fingerprintFixture(t, false)
	grace.store = f.store
	grace.svc.settings = f.store
	grace.svc.pubKey = base64.StdEncoding.EncodeToString(f.pub)
	grace.priv, grace.pub = f.priv, f.pub
	// 用同一把私钥重签并经宽限服务导入，再用强制服务读状态。
	token2 := grace.sign(t, &license.Payload{System: "bi", Fingerprints: []string{testOtherFP}})
	if _, err := grace.svc.Import(context.Background(), token2, "admin", ""); err != nil {
		t.Fatalf("宽限导入失败: %v", err)
	}
	f.svc.InvalidateCache()
	st, err = f.svc.GetStatus(context.Background())
	if err != nil {
		t.Fatalf("强制状态读取失败: %v", err)
	}
	if st.Valid || !strings.Contains(st.Message, "强制模式") || st.FingerprintWarning == "" {
		t.Errorf("切强制后不匹配授权应拒绝并说明: %+v", st)
	}
	if st.LicenseID == "" {
		t.Errorf("拒绝时仍应填充授权字段供诊断: %+v", st)
	}
}

func TestFingerprintEmptyBothModes(t *testing.T) {
	// 宽限：空指纹告警不拒绝（存量无指纹授权迁移期）。
	grace := fingerprintFixture(t, false)
	token := grace.sign(t, &license.Payload{System: "bi"})
	st, err := grace.svc.Import(context.Background(), token, "admin", "")
	if err != nil || !st.Valid {
		t.Fatalf("宽限模式空指纹应放行: %+v, %v", st, err)
	}
	if st.FingerprintMatched || !strings.Contains(st.FingerprintWarning, "未绑定") {
		t.Errorf("空指纹宽限告警异常: matched=%v warning=%q", st.FingerprintMatched, st.FingerprintWarning)
	}

	// 强制：空指纹拒绝导入（载荷无永久不绑机标记，空与未绑定不可区分）。
	enforce := fingerprintFixture(t, true)
	token2 := enforce.sign(t, &license.Payload{System: "bi"})
	if _, err := enforce.svc.Import(context.Background(), token2, "admin", ""); err == nil ||
		!strings.Contains(err.Error(), "未绑定") {
		t.Fatalf("强制模式空指纹应拒绝导入，实际 %v", err)
	}
}

func TestPickMachineMACStability(t *testing.T) {
	mk := func(name, mac string, flags net.Flags) net.Interface {
		addr, _ := net.ParseMAC(mac)
		return net.Interface{Name: name, HardwareAddr: addr, Flags: flags}
	}
	up := net.FlagUp | net.FlagBroadcast
	// 枚举顺序颠倒结果不变（按 MAC 排序）；虚拟网卡不抢占物理网卡。
	a := []net.Interface{
		mk("docker0", "02:42:00:00:00:01", up),
		mk("eth1", "aa:bb:cc:dd:ee:02", up),
		mk("eth0", "aa:bb:cc:dd:ee:01", up),
		mk("lo", "00:00:00:00:00:00", net.FlagLoopback|net.FlagUp),
	}
	b := []net.Interface{a[2], a[0], a[3], a[1]}
	if got := pickMachineMAC(a); got != "aa:bb:cc:dd:ee:01" {
		t.Errorf("pickMachineMAC = %q，期望物理网卡排序首个", got)
	}
	if pickMachineMAC(a) != pickMachineMAC(b) {
		t.Errorf("枚举顺序不应改变选取结果: %q vs %q", pickMachineMAC(a), pickMachineMAC(b))
	}
	// 停用物理网卡不抢占启用网卡；只有虚拟网卡时回落虚拟；全无候选回空。
	down := []net.Interface{
		mk("eth0", "aa:bb:cc:dd:ee:01", net.FlagBroadcast),
		mk("eth1", "aa:bb:cc:dd:ee:02", up),
	}
	if got := pickMachineMAC(down); got != "aa:bb:cc:dd:ee:02" {
		t.Errorf("停用网卡不应被选: %q", got)
	}
	onlyVirtual := []net.Interface{mk("veth123", "02:42:ac:11:00:02", up)}
	if got := pickMachineMAC(onlyVirtual); got != "02:42:ac:11:00:02" {
		t.Errorf("只有虚拟网卡应回落: %q", got)
	}
	if got := pickMachineMAC(nil); got != "" {
		t.Errorf("无网卡应回空串: %q", got)
	}
}
