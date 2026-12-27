package quota

import (
	"context"

	"kama/backend/pkg/pagex"
)

// Limits 是"本次请求生效的配额上限"：键即注册文件里的配额键（quotaDefs），
// 值为上限——正数表示上限，-1 表示无限，未出现的键视为不限制。
type Limits map[string]int

type limitsKey struct{}

// WithLimits 把本次请求生效的配额上限挂到 context 上，由授权门禁中间件在验签通过后调用。
//
// 为什么不改造各业务 Service 的构造函数：授权状态在门禁处已经取到，挂 context 是零额外开销，
// 也与"中间件横切、业务 Service 零侵入"的既有分工一致（创建侧门禁就是这么做的）。
func WithLimits(ctx context.Context, limits Limits) context.Context {
	return context.WithValue(ctx, limitsKey{}, limits)
}

// LimitsFrom 读取配额上限。ok=false 表示本次请求没有授权上下文
// （白名单路径、裸容器测试、尚未接入授权的系统），调用方应一律按"不限制"处理。
func LimitsFrom(ctx context.Context) (Limits, bool) {
	limits, ok := ctx.Value(limitsKey{}).(Limits)
	if !ok || limits == nil {
		return nil, false
	}
	return limits, true
}

// ClipPage 按授权配额裁剪分页结果：库内条数超出授权上限时，只保留授权窗口内的条目，
// total 同步收敛为上限——即"列表条数必须与授权数量一致，超出部分不对外展示"。
//
// 判定口径与创建侧门禁（各系统 LicenseService.CheckQuota）严格一致：
// 只有正数上限才生效；-1（无限）、未覆盖该键、无授权上下文一律不裁剪。
//
// 可见窗口按**本次请求的排序**取前 limit 条，因此换排序可能换出不同的可见子集，
// 但任何一次请求返回的条数都不会超过上限；页码落在窗口之外时返回空列表。
func ClipPage[T any](ctx context.Context, key string, res *pagex.PageResult[T], p pagex.Page) {
	if res == nil {
		return
	}
	limits, ok := LimitsFrom(ctx)
	if !ok {
		return
	}
	limit, ok := limits[key]
	if !ok || limit <= 0 {
		return
	}
	if res.Total <= int64(limit) {
		return
	}

	// 分页参数可能还没归一化（部分 Service 只在内部副本上 Normalize），这里取本地副本处理，
	// 避免为了算 offset 反改调用方持有的 page。
	page := p
	page.Normalize()

	// 先打标记再收敛 total：标记的语义是"这次真的裁掉了内容"（total 未超上限上面已提前返回），
	// 前端只看这个字段决定是否提示"已按授权上限显示前 N 条"。
	res.QuotaLimit = limit
	res.Total = int64(limit)
	offset := page.Offset()
	if offset >= limit {
		res.List = []T{}
		return
	}
	if rest := limit - offset; len(res.List) > rest {
		res.List = res.List[:rest]
	}
}
