package contract

import (
	"sort"

	"github.com/gin-gonic/gin"
	"kama/backend/pkg/adminserver/model/entity"
	"gorm.io/gorm"
)

// EngineRoutes 返回引擎已注册的路由：归一化路径 → 已支持的方法集合（升序）。
func EngineRoutes(engine *gin.Engine) map[string][]string {
	routes := make(map[string][]string)
	if engine == nil {
		return routes
	}
	for _, route := range engine.Routes() {
		path := NormalizePath(route.Path)
		if path == "" {
			continue
		}
		routes[path] = append(routes[path], route.Method)
	}
	for path, methods := range routes {
		sort.Strings(methods)
		routes[path] = methods
	}
	return routes
}

// MissingRoutes 返回前端的哪些路径在引擎里没有任何注册。
//
// apiPrefix 是前端 API 的基础路径（本项目为 adminserver.APIPrefix，即 "/api"）——前端源码里写的是
// 相对基础路径的片段（如 `url: '/auth/me'`），需补前缀后再与引擎路由比较；
// 两侧的动态段（后端 `:id` 与前端 `${id}`）都归一化为 `:param` 后比较。
func MissingRoutes(engine *gin.Engine, apiPrefix string, frontendPaths []string) []string {
	routes := EngineRoutes(engine)
	prefix := NormalizePath(apiPrefix)
	missing := make([]string, 0)
	for _, path := range frontendPaths {
		normalized := NormalizePath(path)
		if prefix != "" {
			normalized = prefix + normalized
		}
		if _, ok := routes[normalized]; !ok {
			missing = append(missing, path)
		}
	}
	sort.Strings(missing)
	return missing
}

// PermissionCatalog 读取后端权限目录（sys_permission.code）。
func PermissionCatalog(db *gorm.DB) ([]string, error) {
	var codes []string
	if err := db.Model(&entity.SysPermission{}).Pluck("code", &codes).Error; err != nil {
		return nil, err
	}
	sort.Strings(codes)
	return codes, nil
}

// MissingPermCodes 返回不在权限目录里的前端权限码。
//
// 超管通配 `*` 不在此校验范围（它是「全部权限」的标记，本就不该登记为一条权限）。
func MissingPermCodes(catalog []string, frontendCodes []string) []string {
	known := make(map[string]struct{}, len(catalog))
	for _, code := range catalog {
		known[code] = struct{}{}
	}
	missing := make([]string, 0)
	for _, code := range frontendCodes {
		if _, ok := known[code]; !ok {
			missing = append(missing, code)
		}
	}
	sort.Strings(missing)
	return missing
}
