// Package static 承载前端构建产物的内嵌静态文件系统（//go:embed all:dist）。
//
// 迁移后静态托管由框架承担：main.go 把 DistFS() 交给 adminserver.Options.EmbedStatic，
// 内核的 NotFoundHandler 负责精确文件命中与 SPA 回退（含外部目录优先）。
package static

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var distFS embed.FS

//go:embed license-registry.json
var registryJSON []byte

// RegistryJSON 返回内嵌的 license-registry.json 原始字节；
// 文件随二进制分发，服务启动时由配额门禁中间件解析。
func RegistryJSON() []byte {
	return registryJSON
}

// DistFS 返回交给框架托管的内嵌文件系统（adminserver.Options.EmbedStatic），已解开 dist/ 前缀。
// 产物缺失（例如尚未打包前端）时返回 nil：框架随即只提供控制面 API 与外部静态目录。
func DistFS() fs.FS {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return nil
	}
	if _, err := fs.Stat(sub, "index.html"); err != nil {
		return nil
	}
	return sub
}
