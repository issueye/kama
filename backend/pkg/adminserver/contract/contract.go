// Package contract 提供「前端契约 ↔ 后端实现」的一致性自检工具，供各宿主的测试使用。
//
// 起因：框架抽取与接口调整过程中，前端调用的路径/权限码曾多次与后端实现脱节，
// 且**没有任何编译期或运行期报错**——只有等用户点开页面才暴露（404、误判无权限、字段缺失）。
// 本包把这些人工比对固化成可自动运行的断言：
//
//	paths, _ := contract.FrontendAPIPaths("web/src/api", "../frontend/admin-web/src/api")
//	if missing := contract.MissingRoutes(app.Engine(), paths); len(missing) > 0 { ... }
//	codes, _ := contract.FrontendPermCodes("web/src/types/permission.ts")
//	catalog, _ := contract.PermissionCatalog(app.DB())
//	if missing := contract.MissingPermCodes(catalog, codes); len(missing) > 0 { ... }
package contract

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// urlLiteralPattern 匹配前端 API 层的 url 字面量：url: '/x'、url: "/x"、url: `/x/${id}`
var urlLiteralPattern = regexp.MustCompile("url:\\s*(?:'([^']*)'|\"([^\"]*)\"|`([^`]*)`)")

// permEntryPattern 匹配前端权限字典条目：NAME: 'code',
//
// 要求整行就是「键: 字面量（可选逗号与行尾注释）」，因此 `NAME: 'a:' + SUFFIX` 这类拼接写法不会被误当成字面量值。
var permEntryPattern = regexp.MustCompile(`(?m)^\s*[A-Z][A-Z0-9_]*\s*:\s*(?:'([^']+)'|"([^"]+)")\s*,?\s*(?://.*)?$`)

// FrontendAPIPaths 解析若干目录下前端 API 源码里的 url 字面量，返回归一化后的路径（升序、去重）。
// 目录不存在会被忽略，便于同一份断言同时适配不同宿主的目录布局。
func FrontendAPIPaths(dirs ...string) ([]string, error) {
	seen := map[string]struct{}{}
	for _, dir := range dirs {
		entries, err := os.ReadDir(dir)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return nil, fmt.Errorf("contract: 读取目录 %s 失败: %w", dir, err)
		}
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			ext := strings.ToLower(filepath.Ext(entry.Name()))
			if ext != ".ts" && ext != ".tsx" {
				continue
			}
			raw, err := os.ReadFile(filepath.Join(dir, entry.Name()))
			if err != nil {
				return nil, fmt.Errorf("contract: 读取文件 %s 失败: %w", entry.Name(), err)
			}
			for _, match := range urlLiteralPattern.FindAllStringSubmatch(string(raw), -1) {
				literal := firstNonEmpty(match[1], match[2], match[3])
				if path := NormalizePath(literal); path != "" {
					seen[path] = struct{}{}
				}
			}
		}
	}
	return sortedKeys(seen), nil
}

// FrontendPermCodes 解析前端权限字典文件（形如 `NAME: 'code',`）的取值，返回升序、去重结果。
func FrontendPermCodes(files ...string) ([]string, error) {
	seen := map[string]struct{}{}
	for _, file := range files {
		raw, err := os.ReadFile(file)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			return nil, fmt.Errorf("contract: 读取文件 %s 失败: %w", file, err)
		}
		for _, match := range permEntryPattern.FindAllStringSubmatch(string(raw), -1) {
			if code := firstNonEmpty(match[1], match[2]); code != "" {
				seen[code] = struct{}{}
			}
		}
	}
	return sortedKeys(seen), nil
}

// NormalizePath 把前端路径与后端路由统一成可比形式：
// 去掉空白与查询串、去掉末尾斜杠，并把动态段（`:id` 或模板串里的 `${...}`）统一成 `:param`。
func NormalizePath(raw string) string {
	path := strings.TrimSpace(raw)
	if idx := strings.IndexAny(path, "?#"); idx >= 0 {
		path = path[:idx]
	}
	if path == "" {
		return ""
	}
	segments := strings.Split(path, "/")
	for i, segment := range segments {
		if strings.HasPrefix(segment, ":") || strings.HasPrefix(segment, "${") {
			segments[i] = ":param"
		}
	}
	normalized := strings.Join(segments, "/")
	if len(normalized) > 1 {
		normalized = strings.TrimSuffix(normalized, "/")
	}
	return normalized
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}

func sortedKeys(set map[string]struct{}) []string {
	out := make([]string, 0, len(set))
	for key := range set {
		out = append(out, key)
	}
	sort.Strings(out)
	return out
}
