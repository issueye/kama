// Package static 承载前端构建产物的内嵌静态文件系统（//go:embed all:dist）。
// dist/index.html 由 `web/` 前端构建直接产出（vite outDir 指向本目录），
// 随 go build 内嵌，单二进制分发。
package static

import (
	"embed"
	"io"
	"io/fs"
	"net/http"
	"strings"
)

//go:embed all:dist
var distFS embed.FS

// DistFS 返回内嵌静态资源的 fs.FS（已解开 dist/ 前缀），供 adminserver.Options.EmbedStatic 使用。
func DistFS() fs.FS {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return nil
	}
	return sub
}

// FS 返回内嵌的静态资源文件系统（已解开 dist/ 前缀）。
func FS() (http.FileSystem, bool) {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return nil, false
	}
	f, err := sub.Open("index.html")
	if err != nil {
		return nil, false
	}
	_ = f.Close()
	return http.FS(sub), true
}

// OpenFile 尝试打开内嵌的静态资源文件（以 / 开头或相对路径均可）。
func OpenFile(name string) (fs.File, error) {
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		return nil, err
	}
	clean := strings.TrimPrefix(name, "/")
	if clean == "" {
		clean = "index.html"
	}
	return sub.Open(clean)
}

// Exists 检查内嵌资源中是否存在指定文件且不是目录。
func Exists(name string) bool {
	f, err := OpenFile(name)
	if err != nil {
		return false
	}
	defer func() { _ = f.Close() }()
	stat, err := f.Stat()
	if err != nil || stat.IsDir() {
		return false
	}
	return true
}

// ReadFile 读取内嵌资源的完整字节内容。
func ReadFile(name string) ([]byte, error) {
	f, err := OpenFile(name)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	return io.ReadAll(f)
}
