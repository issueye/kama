package license

import (
	"context"

	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
)

// EntitlementChecker 组合 DB 特性开关与产品授权特性。
// IsEnabled 适配现有 middleware.FeatureChecker；Check 保留错误信息给服务层。
// LicenseProvider 为空时表示宿主没有接入授权产品模块，此时只使用 DB 开关。
type EntitlementChecker interface {
	IsEnabled(name string) bool
	Check(ctx context.Context, name string) (bool, error)
}

type entitlementChecker struct {
	db      FeatureProvider
	license LicenseProvider
}

// NewEntitlementChecker 构造 DB ∧ License 特性检查器。licenseProvider 为 nil 时为 DB-only。
func NewEntitlementChecker(db FeatureProvider, licenseProvider LicenseProvider) EntitlementChecker {
	return &entitlementChecker{db: db, license: licenseProvider}
}

func (c *entitlementChecker) Check(ctx context.Context, name string) (bool, error) {
	if c == nil || c.db == nil || !c.db.IsEnabled(name) {
		return false, nil
	}
	if c.license == nil {
		return true, nil
	}
	status, err := c.license.GetStatus(ctx)
	if err != nil {
		return false, err
	}
	if status == nil || !status.Valid {
		return false, nil
	}
	for _, feature := range status.Features {
		if feature == name {
			return true, nil
		}
	}
	return false, nil
}

func (c *entitlementChecker) IsEnabled(name string) bool {
	enabled, err := c.Check(context.Background(), name)
	return err == nil && enabled
}

// ClipPage 是授权模块的展示侧分页裁剪 helper。Guard 已把有效配额挂入请求 context；
// service 查询后调用本函数即可让列表条数与授权上限一致。
func ClipPage[T any](ctx context.Context, key string, result *pagex.PageResult[T], page pagex.Page) {
	quota.ClipPage(ctx, key, result, page)
}
