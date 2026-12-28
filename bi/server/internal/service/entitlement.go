package service

import (
	"context"
	"fmt"

	"bi/internal/bizcode"
	"bi/internal/model/types"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/quota"
)

// entitlement.go 是剩余配额（assetStorageMB/widgetsPerScreen/minRefreshSec）与
// 功能键的业务判定点。创建侧 7 键由 quota 门禁中间件拦截，这里补齐只展示未执行的键。
//
// 判定口径与 ClipPage 一致：无授权上下文（白名单投放通道、裸服务单测）不限制；
// 影子回滚模式（enforcement=false）整体放行。强制模式下生效配额恒覆盖注册表全部键，
// 键缺失按未登记处理并拒绝（fail-closed），不退化为不限。

// entitlementEnforced 报告本次请求是否执行功能/剩余配额判定。
func entitlementEnforced(ctx context.Context) bool {
	if _, ok := quota.LimitsFrom(ctx); !ok {
		return false
	}
	enforce, present := quota.EnforcementFrom(ctx)
	return !present || enforce
}

// requireFeature 功能键判定：未包含该功能 → B0543。
func requireFeature(ctx context.Context, key, label string) error {
	if !entitlementEnforced(ctx) {
		return nil
	}
	if allowed, _ := quota.HasFeature(ctx, key); !allowed {
		return errcode.New(bizcode.B0543, errcode.WithMsg(
			fmt.Sprintf("当前授权版本未包含「%s」功能，请升级版本或联系供应商", label)))
	}
	return nil
}

// entitlementLimit 取强制模式下的生效上限；-1 表示无限（ok=false 表示不限制）。
func entitlementLimit(ctx context.Context, key string) (limit int, enforced bool, err error) {
	if !entitlementEnforced(ctx) {
		return 0, false, nil
	}
	limits, _ := quota.LimitsFrom(ctx)
	limit, ok := limits[key]
	if !ok {
		return 0, true, errcode.New(errcode.B0100, errcode.WithMsg("配额键未在授权注册表中登记："+key))
	}
	if limit == -1 {
		return 0, false, nil
	}
	if limit <= 0 {
		return 0, true, errcode.New(errcode.B0100, errcode.WithMsg(
			fmt.Sprintf("授权配额 %s 取值非法：%d", key, limit)))
	}
	return limit, true, nil
}

// checkWidgetsPerScreen 每屏组件数判定：count 为保存后的组件总数。
func checkWidgetsPerScreen(ctx context.Context, count int) error {
	limit, enforced, err := entitlementLimit(ctx, quotaKeyWidgetsPerScreen)
	if err != nil || !enforced {
		return err
	}
	if count > limit {
		return errcode.New(bizcode.B0540, errcode.WithMsg(
			fmt.Sprintf("超出授权配额限制：每屏组件数上限为 %d，当前 %d", limit, count)))
	}
	return nil
}

// checkMinRefreshSec 最小刷新间隔判定：0 表示不自动刷新，恒放行；
// 正数小于授权下限 → B0540（刷新越频繁对数据源压力越大，版本以此分级）。
func checkMinRefreshSec(ctx context.Context, sec int) error {
	if sec <= 0 {
		return nil
	}
	limit, enforced, err := entitlementLimit(ctx, quotaKeyMinRefreshSec)
	if err != nil || !enforced {
		return err
	}
	if sec < limit {
		return errcode.New(bizcode.B0540, errcode.WithMsg(
			fmt.Sprintf("超出授权配额限制：最小刷新间隔为 %d 秒，当前 %d 秒", limit, sec)))
	}
	return nil
}

// checkWidgetRefreshInterval 组件 dataConfig.refreshInterval 判定（缺省 0 不刷新）。
func checkWidgetRefreshInterval(ctx context.Context, raw types.JSONRaw) error {
	m := raw.ToMap()
	if m == nil {
		return nil
	}
	switch v := m["refreshInterval"].(type) {
	case float64:
		return checkMinRefreshSec(ctx, int(v))
	case int:
		return checkMinRefreshSec(ctx, v)
	case int64:
		return checkMinRefreshSec(ctx, int(v))
	}
	return nil
}

// checkAssetStorage 资源存储判定：usedBytes 为现有素材总字节，addBytes 为本次上传字节。
func checkAssetStorage(ctx context.Context, usedBytes, addBytes int64) error {
	limitMB, enforced, err := entitlementLimit(ctx, quotaKeyAssetStorageMB)
	if err != nil || !enforced {
		return err
	}
	limitBytes := int64(limitMB) << 20
	if usedBytes+addBytes > limitBytes {
		return errcode.New(bizcode.B0540, errcode.WithMsg(
			fmt.Sprintf("超出授权配额限制：资源存储上限为 %dMB，已用 %.1fMB", limitMB, float64(usedBytes)/(1<<20))))
	}
	return nil
}
