package quota

import (
	"context"
	"net/http"
	"regexp"
	"sync"

	"github.com/gin-gonic/gin"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/logx"
	"kama/backend/pkg/response"
)

// QuotaChecker 是配额检查的最小接口。LicenseService 等授权提供者实现它。
type QuotaChecker interface {
	// CheckQuota 检查指定配额键的当前使用量是否已达上限。
	CheckQuota(ctx context.Context, key string, current int64) error
}

// FailurePolicy 决定注册规则无法完成计数时如何处理创建请求。
type FailurePolicy string

const (
	// FailurePolicyFailClosed 拒绝请求，保证授权配额不会被绕过。默认值。
	FailurePolicyFailClosed FailurePolicy = "fail_closed"
	// FailurePolicyDegraded 放行请求，但记录告警并通过 X-Admin-Quota-Status: degraded
	// 明确标记降级。适合确实无法实时计数的系统，调用方必须能观察并处理该状态。
	FailurePolicyDegraded FailurePolicy = "degraded"
)

// DegradedHeader 是配额无法确认时返回的降级状态头。
const DegradedHeader = "X-Admin-Quota-Status"

// MiddlewareOptions 是严格配额门禁配置。
type MiddlewareOptions struct {
	FailurePolicy FailurePolicy
	// OnDegraded 在计数缺失或失败时调用。实现方可以更新可查询的授权状态。
	OnDegraded func(error)
}

type compiledResource struct {
	QuotaKey string
	Counter  func(context.Context) (int64, error)
	pathRe   *regexp.Regexp
}

// Middleware 保留既有 fail-open 行为，供已经按旧语义接入的系统平滑使用。
// 新接入的授权产品模块应使用 MiddlewareWithOptions，并显式选择失败策略。
func Middleware(checker QuotaChecker, registry *Registry, counterMap map[string]func(context.Context) (int64, error)) gin.HandlerFunc {
	return MiddlewareWithOptions(checker, registry, counterMap, MiddlewareOptions{
		FailurePolicy: FailurePolicyDegraded,
		OnDegraded:    func(error) {},
	})
}

// MiddlewareWithOptions 根据注册文件拦截 POST/PUT 创建类请求。注册规则覆盖普通创建、
// 导入、复制与从模板派生等所有会增加资源数量的旁路；业务路由无需引入配额逻辑。
//
// 与旧 Middleware 的关键差异：注册表缺失、checker 缺失、规则计数函数缺失或计数失败
// 均按 FailurePolicy 处理，绝不静默忽略。默认调用方应使用 fail_closed；显式选择
// degraded 时也会写告警、回调 OnDegraded 并返回状态头。
//
// 并发：命中规则的请求在「计数 → 判定 → 业务创建」全程串行化（进程内互斥），
// 消除先计数后创建的 TOCTOU 超限。代价是创建类请求互斥排队——创建本就是低频写操作，
// 且单实例部署下这是唯一能覆盖全部旁路入口（复制/导入/派生）的原子化手段；
// 多实例部署需另行以数据库锁/唯一约束兜底，进程内锁不跨实例。
func MiddlewareWithOptions(
	checker QuotaChecker,
	registry *Registry,
	counterMap map[string]func(context.Context) (int64, error),
	options MiddlewareOptions,
) gin.HandlerFunc {
	if options.FailurePolicy == "" {
		options.FailurePolicy = FailurePolicyFailClosed
	}
	resources := compileResources(registry, counterMap)
	var createMu sync.Mutex

	return func(c *gin.Context) {
		method := c.Request.Method
		if method != http.MethodPost && method != http.MethodPut {
			c.Next()
			return
		}
		if registry == nil {
			handleQuotaFailure(c, options, errcode.New(errcode.B0100, errcode.WithMsg("配额注册表缺失，创建请求已拒绝")))
			return
		}

		subject := method + " " + c.Request.URL.Path
		for i := range resources {
			res := &resources[i]
			if !res.pathRe.MatchString(subject) {
				continue
			}
			// 计数与创建同临界区：锁持有到业务 handler 完成（含 degraded 放行路径）。
			createMu.Lock()
			defer createMu.Unlock()
			if res.Counter == nil {
				handleQuotaFailure(c, options, errcode.New(errcode.B0100, errcode.WithMsg("配额资源计数未注册")))
				return
			}
			current, err := res.Counter(c.Request.Context())
			if err != nil {
				handleQuotaFailure(c, options, errcode.New(errcode.B0100, errcode.WithMsg("配额资源计数失败"), errcode.WithCause(err)))
				return
			}
			if checker == nil {
				handleQuotaFailure(c, options, errcode.New(errcode.B0100, errcode.WithMsg("配额检查器未注册")))
				return
			}
			if err := checker.CheckQuota(c.Request.Context(), res.QuotaKey, current); err != nil {
				response.FailErr(c, err)
				c.Abort()
				return
			}
			c.Next()
			return
		}
		c.Next()
	}
}

func handleQuotaFailure(c *gin.Context, options MiddlewareOptions, err error) {
	logx.L().Warn("配额门禁：无法确认配额状态",
		"policy", options.FailurePolicy,
		"path", c.Request.URL.Path,
		"method", c.Request.Method,
		"error", err,
	)
	if options.OnDegraded != nil {
		options.OnDegraded(err)
	}
	if options.FailurePolicy == FailurePolicyDegraded {
		c.Header(DegradedHeader, "degraded")
		c.Next()
		return
	}
	response.FailErr(c, err)
	c.Abort()
}

func compileResources(registry *Registry, counterMap map[string]func(context.Context) (int64, error)) []compiledResource {
	if registry == nil {
		return nil
	}
	out := make([]compiledResource, 0, len(registry.Resources))
	for _, res := range registry.Resources {
		re, err := regexp.Compile(res.PathPattern)
		if err != nil {
			logx.L().Error("配额门禁：注册文件路径正则非法，已跳过",
				"quota_key", res.QuotaKey,
				"path_pattern", res.PathPattern,
				"error", err,
			)
			continue
		}
		out = append(out, compiledResource{
			QuotaKey: res.QuotaKey,
			Counter:  counterMap[res.QuotaKey],
			pathRe:   re,
		})
	}
	return out
}
