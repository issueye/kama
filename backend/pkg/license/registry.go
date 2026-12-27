// registry.go：签发侧按产品注册文件（license-registry.json）的额外闸门。
// 配额键/功能键/版本预设全部来自各产品提供的注册文件，签发时按白名单与
// 版本预设校验，防内部误签；内核自身不内置任何产品的定义。
package license

import (
	"fmt"
	"strings"

	"kama/backend/pkg/quota"
)

// ValidateAgainstRegistry 按注册文件校验载荷：
//   - 先执行不依赖业务系统的结构与通用安全校验；
//   - 普通注册表要求载荷 system 非空且与注册表 system 精确一致；
//   - 仅显式 system="*" 的通配注册表允许跨系统，但仍要求载荷 system 非空；
//   - edition、配额键、功能键必须在注册文件白名单内。
//
// 注册表的版本预设下限策略仍由本函数负责，避免 Validate/ValidateForIssue
// 携带任何产品专属白名单。调用方可将本函数与 ValidateForIssue 叠加使用。
func ValidateAgainstRegistry(p *Payload, reg *quota.Registry) error {
	if p == nil {
		return fmt.Errorf("%w: 载荷为空", ErrIssueRejected)
	}
	if reg == nil {
		return fmt.Errorf("%w: 注册文件为空", ErrIssueRejected)
	}
	if err := Validate(p); err != nil {
		return err
	}
	if strings.TrimSpace(p.System) == "" {
		return fmt.Errorf("%w: 载荷 system 不能为空；普通注册表要求明确绑定目标系统", ErrIssueRejected)
	}
	if reg.System != "*" && p.System != reg.System {
		return fmt.Errorf("%w: 载荷目标系统 %q 与注册文件 %q 不一致", ErrIssueRejected, p.System, reg.System)
	}
	ed, ok := reg.Edition(p.Edition)
	if !ok {
		return fmt.Errorf("%w: 系统 %q 的注册文件不包含版本 %q（可用版本：%s）",
			ErrIssueRejected, reg.System, p.Edition, joinEditionNames(reg))
	}
	for key := range p.Quotas {
		if !reg.KnownQuotaKey(key) {
			return fmt.Errorf("%w: 配额键 %q 不在系统 %q 的注册白名单内（配额键：%s）",
				ErrIssueRejected, key, reg.System, joinKeys(reg.QuotaKeys()))
		}
	}
	seenFeatures := make(map[string]struct{}, len(p.Features))
	for _, f := range p.Features {
		if !reg.KnownFeatureKey(f) {
			return fmt.Errorf("%w: 功能键 %q 不在系统 %q 的注册白名单内（功能键：%s）",
				ErrIssueRejected, f, reg.System, joinKeys(reg.FeatureKeys()))
		}
		if _, exists := seenFeatures[f]; exists {
			return fmt.Errorf("%w: 功能键 %q 重复", ErrIssueRejected, f)
		}
		seenFeatures[f] = struct{}{}
	}
	// 专业版防降配策略：下限来自注册表的版本预设，而非任何内置数值。
	if p.Edition == EditionProfessional {
		for key, v := range p.Quotas {
			floor, ok := ed.Quotas[key]
			if !ok {
				continue
			}
			if v >= 0 && v < floor {
				return fmt.Errorf("%w: 专业版配额 %q=%d 低于注册文件预设值 %d，疑似降配误签，已拒绝",
					ErrIssueRejected, key, v, floor)
			}
		}
	}
	return nil
}

func joinEditionNames(reg *quota.Registry) string {
	names := make([]string, 0, len(reg.Editions))
	for name := range reg.Editions {
		names = append(names, name)
	}
	return joinKeys(names)
}

func joinKeys(keys []string) string {
	return strings.Join(keys, " / ")
}
