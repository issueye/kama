package adminserver

import (
	"github.com/gin-gonic/gin"
	"github.com/samber/do"
)

// APIGuard 由模块实现：向框架索取挂在 /api 全局链路上的拦截器。
//
// 用途是「既不隶属某个业务模块、又必须覆盖全部接口」的横切校验——典型是宿主的
// 授权门禁（无有效授权时全站拦截，仅放行登录/向导/授权/投放白名单）与配额门禁
// （按注册文件拦截创建类请求）。这类校验若只能挂在模块自己的路由组上，框架内置
// 路由（/api/users、/api/auth/* 等）就会成为绕过口子。
//
// 时机：RegisterDI 之后、路由注册之前调用，因此实现方可以从容器取用本模块装配好的
// 服务；返回的中间件按模块注册顺序挂载，且**早于鉴权中间件**（无授权时用户仍需能登录
// 与导入授权）。
type APIGuard interface {
	GuardAPI(i *do.Injector) []gin.HandlerFunc
}

// apiGuards 收集所有实现 APIGuard 的已注册模块提供的拦截器。
func (a *Application) apiGuards(i *do.Injector) []gin.HandlerFunc {
	out := make([]gin.HandlerFunc, 0)
	for _, mod := range a.modules {
		guard, ok := mod.(APIGuard)
		if !ok {
			continue
		}
		middlewares := guard.GuardAPI(i)
		for _, mw := range middlewares {
			if mw != nil {
				out = append(out, mw)
			}
		}
	}
	return out
}
