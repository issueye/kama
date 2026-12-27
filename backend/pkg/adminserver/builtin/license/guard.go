package license

import (
	"context"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/quota"
	"kama/backend/pkg/response"
)

// LicenseGuard 是仅负责产品授权有效性的 API Guard。白名单用于登录/SSO、授权导入与
// 状态查询、初始化向导和探活；所有其他 /api 请求必须先持有有效授权。
//
// 它被 AdminServer 挂在认证之前，因此登录或 SSO 成功只代表身份认证，不能绕过产品授权。
func LicenseGuard(provider LicenseProvider, publicPathPatterns []string) gin.HandlerFunc {
	patterns, err := normalizePatterns(publicPathPatterns)
	if err != nil {
		panic(err)
	}
	return func(c *gin.Context) {
		if isPublicPath(c.Request.URL.Path, patterns) {
			c.Next()
			return
		}
		if provider == nil {
			response.Fail(c, errcode.B0520, errcode.WithMsg("授权服务未注册"))
			c.Abort()
			return
		}
		status, statusErr := provider.GetStatus(c.Request.Context())
		if statusErr != nil {
			response.Fail(c, errcode.B0100, errcode.WithMsg("授权状态读取失败，业务操作已拒绝"))
			c.Abort()
			return
		}
		if status == nil || !status.Valid {
			response.Fail(c, errcode.B0520, errcode.WithMsg("未激活授权，请先在系统设置中导入授权文件"))
			c.Abort()
			return
		}
		c.Request = c.Request.WithContext(quota.WithLimits(c.Request.Context(), cloneMap(status.Quotas)))
		c.Next()
	}
}

// APIGuard 返回按正确顺序执行的授权 Guard 与严格配额 Middleware。模块必须把它作为
// APIGuard.GuardAPI 的返回值交给 AdminServer；该链路早于 auth middleware。
func APIGuard(service *LicenseService) []gin.HandlerFunc {
	if service == nil || !service.config.Enabled {
		return nil
	}
	guard := LicenseGuard(service, service.config.PublicPathPatterns)
	registry, err := quota.ParseRegistry([]byte(service.config.RegistryJSON))
	if err != nil {
		// NewService 已严格解析；这里失败代表运行期配置被破坏，fail closed。
		guard = LicenseGuard(statusProviderFunc(func(context.Context) (*LicenseStatus, error) {
			return nil, err
		}), service.config.PublicPathPatterns)
		return []gin.HandlerFunc{guard}
	}
	counters := make(map[string]func(context.Context) (int64, error), len(service.config.ResourceCounters))
	for key, counter := range service.config.ResourceCounters {
		if counter != nil {
			quotaKey := key
			counters[quotaKey] = func(ctx context.Context) (int64, error) {
				return counter.Count(ctx, quotaKey)
			}
		}
	}
	options := quota.MiddlewareOptions{
		FailurePolicy: service.config.QuotaFailurePolicy,
		OnDegraded:    service.markQuotaDegraded,
	}
	quotaGate := quota.MiddlewareWithOptions(service, registry, counters, options)
	// 白名单不仅跳过授权状态，也必须跳过配额：导入授权本身不能被注册表或计数故障锁死。
	quotaGate = skipPublicPaths(quotaGate, service.config.PublicPathPatterns)
	return []gin.HandlerFunc{guard, quotaGate}
}

type statusProviderFunc func(context.Context) (*LicenseStatus, error)

func (f statusProviderFunc) GetStatus(ctx context.Context) (*LicenseStatus, error) { return f(ctx) }

func skipPublicPaths(next gin.HandlerFunc, patterns []string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if isPublicPath(c.Request.URL.Path, patterns) {
			c.Next()
			return
		}
		next(c)
	}
}
