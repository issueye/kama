// Package filestore 承接上传文件的落盘与静态访问路径安全：
// 文件名一律由服务端按 UUID 重新生成（不信任用户原名），读取时按扩展名白名单
// 与目录封闭性双重校验，杜绝路径穿越与任意文件读取（DOC-04 §3.7 #53/#54）。
package filestore

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/google/uuid"
)

// ScreenDir 大屏简介图的磁盘根目录：与默认 SQLite DSN data/bi.db 同为进程工作目录相对路径。
const ScreenDir = "data/uploads/screen"

// URLPrefix 简介图对外 URL 前缀，落库与出参恒为该形态（DOC-04 §3.7 thumb 字段）。
const URLPrefix = "/api/files/screen/"

// TemplateDir 模板缩略图的磁盘根目录（DOC-04 §3.13 #64/#65）。
const TemplateDir = "data/uploads/template"

// TemplateURLPrefix 模板缩略图对外 URL 前缀。
const TemplateURLPrefix = "/api/files/template/"

// CompositeDir 组合缩略图的磁盘根目录（DOC-04 §3.14 #72/#73）。
const CompositeDir = "data/uploads/composite"

// CompositeURLPrefix 组合缩略图对外 URL 前缀。
const CompositeURLPrefix = "/api/files/composite/"

// MaxImageBytes 单张简介图体积上限：5MB。
const MaxImageBytes = 5 << 20

// ErrNotImage 文件头魔数不在图片白名单内。
var ErrNotImage = errors.New("仅支持 png / jpg / gif / webp 图片")

// screenNameRe 是 ServeScreenThumb 对 :name 的唯一放行形态——
// 文件名全部由 SaveImage 生成（uuid + 受控扩展名），天然不含路径分隔符。
var screenNameRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|gif|webp)$`)

// DetectImageExt 按文件头魔数判断图片类型并返回规范扩展名（不含点）。
// 只读头部即可判定，无需整文件解码；无法识别时返回 ErrNotImage。
func DetectImageExt(head []byte) (string, error) {
	switch {
	case len(head) >= 8 && string(head[:8]) == "\x89PNG\r\n\x1a\n":
		return "png", nil
	case len(head) >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF:
		return "jpg", nil
	case len(head) >= 6 &&
		(string(head[:6]) == "GIF87a" || string(head[:6]) == "GIF89a"):
		return "gif", nil
	case len(head) >= 12 && string(head[:4]) == "RIFF" && string(head[8:12]) == "WEBP":
		return "webp", nil
	default:
		return "", ErrNotImage
	}
}

// SaveImage 把图片内容以 UUID 文件名写入 dir，返回对外 URL（URLPrefix + 文件名）。
// 目录不存在时自动创建；同目录下 UUID 碰撞概率可忽略，不做重试。
func SaveImage(dir string, content []byte, ext string) (string, error) {
	return SaveImageWithPrefix(dir, URLPrefix, content, ext)
}

// SaveImageWithPrefix 与 SaveImage 同语义，返回 prefix + 文件名：
// 模板/组合缩略图分目录落盘，对外前缀各不相同（DOC-04 §3.13/#64、§3.14/#72）。
func SaveImageWithPrefix(dir, prefix string, content []byte, ext string) (string, error) {
	name := uuid.NewString() + "." + ext
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("创建上传目录失败: %w", err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), content, 0o644); err != nil {
		return "", fmt.Errorf("写入图片文件失败: %w", err)
	}
	return prefix + name, nil
}

// Resolve 把对外 URL 解析为 dir 下的安全绝对路径。
// 非 URLPrefix 形态、文件名不合法或越出 dir 一律返回 ok=false，调用方据此回 404。
func Resolve(dir, url string) (path string, ok bool) {
	return ResolveWithPrefix(dir, URLPrefix, url)
}

// ResolveWithPrefix 与 Resolve 同语义，按给定 prefix 校验 URL 形态：
// 模板/组合静态访问各走自己的前缀与目录（DOC-04 §3.13/#65、§3.14/#73）。
func ResolveWithPrefix(dir, prefix, url string) (path string, ok bool) {
	if !strings.HasPrefix(url, prefix) {
		return "", false
	}
	name := strings.TrimPrefix(url, prefix)
	if !screenNameRe.MatchString(name) {
		return "", false
	}
	path = filepath.Join(dir, filepath.FromSlash(name))
	if !strings.HasPrefix(filepath.Clean(path), filepath.Clean(dir)+string(os.PathSeparator)) {
		return "", false
	}
	return path, true
}

// Open 按对外 URL 打开只读文件，并给出按扩展名推断的 Content-Type。
// 文件不存在或 URL 不合法返回错误，调用方据此回 404。
func Open(dir, url string) (*os.File, string, error) {
	path, ok := Resolve(dir, url)
	if !ok {
		return nil, "", os.ErrNotExist
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, "", err
	}
	return f, ContentTypeOf(url), nil
}

// Remove 尽力删除 URL 对应的磁盘文件：URL 不合法或文件不存在都静默忽略，
// 只清理不阻断主流程（上层用于换图/清空后的旧图回收）。
func Remove(dir, url string) {
	RemoveWithPrefix(dir, URLPrefix, url)
}

// RemoveWithPrefix 与 Remove 同语义，按给定 prefix 校验后删除：
// 模板/组合换图回收各走自己的前缀，避免跨目录误删。
func RemoveWithPrefix(dir, prefix, url string) {
	path, ok := ResolveWithPrefix(dir, prefix, url)
	if !ok {
		return
	}
	_ = os.Remove(path)
}

// OpenWithPrefix 与 Open 同语义，按给定 prefix 打开只读文件。
func OpenWithPrefix(dir, prefix, url string) (*os.File, string, error) {
	path, ok := ResolveWithPrefix(dir, prefix, url)
	if !ok {
		return nil, "", os.ErrNotExist
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, "", err
	}
	return f, ContentTypeOf(url), nil
}

// ContentTypeOf 按对外 URL 扩展名给出静态访问的 Content-Type。
func ContentTypeOf(url string) string {
	switch {
	case strings.HasSuffix(url, ".png"):
		return "image/png"
	case strings.HasSuffix(url, ".jpg"), strings.HasSuffix(url, ".jpeg"):
		return "image/jpeg"
	case strings.HasSuffix(url, ".gif"):
		return "image/gif"
	case strings.HasSuffix(url, ".webp"):
		return "image/webp"
	default:
		return "application/octet-stream"
	}
}
