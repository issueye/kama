package filestore

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// 本文件承接资源管理模块（DOC-04 §3.15）的落盘与静态访问路径安全：
// 与简介图/缩略图同构（UUID 文件名 + 扩展名白名单 + 目录封闭校验），
// 但媒体类型覆盖图片 / 视频 / 音频三类，类型判定只信魔数不信扩展名。

// AssetDir 资源文件的磁盘根目录：默认与配置 resource.dir 一致，
// 配置可覆盖（BI_RESOURCE_DIR），service 层经包级 var 注入便于测试替换。
const AssetDir = "data/uploads/asset"

// AssetURLPrefix 资源文件对外 URL 前缀，落库与出参恒为该形态（DOC-04 §3.15 url 字段）。
const AssetURLPrefix = "/api/files/asset/"

// ErrNotMedia 文件头魔数不在媒体白名单内。
var ErrNotMedia = errors.New("仅支持 png / jpg / gif / webp 图片，mp4 / webm 视频，mp3 / wav / ogg 音频")

// assetNameRe 是 ServeAsset 对 :name 的唯一放行形态——
// 文件名全部由 SaveAsset 生成（uuid + 受控扩展名），天然不含路径分隔符。
var assetNameRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|jpeg|gif|webp|mp4|webm|mp3|wav|ogg)$`)

// MediaKind 是资源的逻辑类型：魔数检测的产出、列表筛选的入参。
type MediaKind string

const (
	KindImage MediaKind = "image"
	KindVideo MediaKind = "video"
	KindAudio MediaKind = "audio"
)

// DetectMediaKind 按文件头魔数判定媒体类型，返回 kind、规范扩展名（不含点）与 MIME。
// 只读头部即可判定；无法识别时返回 ErrNotMedia。
func DetectMediaKind(head []byte) (MediaKind, string, string, error) {
	switch {
	// 图片：与 DetectImageExt 同一套魔数。
	case len(head) >= 8 && string(head[:8]) == "\x89PNG\r\n\x1a\n":
		return KindImage, "png", "image/png", nil
	case len(head) >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF:
		return KindImage, "jpg", "image/jpeg", nil
	case len(head) >= 6 &&
		(string(head[:6]) == "GIF87a" || string(head[:6]) == "GIF89a"):
		return KindImage, "gif", "image/gif", nil
	case len(head) >= 12 && string(head[:4]) == "RIFF" && string(head[8:12]) == "WEBP":
		return KindImage, "webp", "image/webp", nil

	// 视频：mp4 的 ftyp 盒（偏移 4）与 webm 的 EBML 头。
	case len(head) >= 12 && string(head[4:8]) == "ftyp":
		return KindVideo, "mp4", "video/mp4", nil
	case len(head) >= 4 && head[0] == 0x1A && head[1] == 0x45 && head[2] == 0xDF && head[3] == 0xA3:
		return KindVideo, "webm", "video/webm", nil

	// 音频：mp3（ID3 标签或帧头）、wav（RIFF/WAVE）、ogg（OggS 页头）。
	case len(head) >= 3 && string(head[:3]) == "ID3":
		return KindAudio, "mp3", "audio/mpeg", nil
	case len(head) >= 2 && head[0] == 0xFF && head[1]&0xE0 == 0xE0:
		return KindAudio, "mp3", "audio/mpeg", nil
	case len(head) >= 12 && string(head[:4]) == "RIFF" && string(head[8:12]) == "WAVE":
		return KindAudio, "wav", "audio/wav", nil
	case len(head) >= 4 && string(head[:4]) == "OggS":
		return KindAudio, "ogg", "audio/ogg", nil

	default:
		return "", "", "", ErrNotMedia
	}
}

// SaveAsset 把媒体内容以 UUID 文件名写入 dir，返回对外 URL（AssetURLPrefix + 文件名）。
// 目录不存在时自动创建；同目录下 UUID 碰撞概率可忽略，不做重试。
func SaveAsset(dir string, content []byte, ext string) (string, error) {
	return SaveImageWithPrefix(dir, AssetURLPrefix, content, ext)
}

// ResolveAsset 把对外 URL 解析为 dir 下的安全绝对路径。
// 非 AssetURLPrefix 形态、文件名不合法或越出 dir 一律返回 ok=false，调用方据此回 404。
func ResolveAsset(dir, url string) (path string, ok bool) {
	if !strings.HasPrefix(url, AssetURLPrefix) {
		return "", false
	}
	name := strings.TrimPrefix(url, AssetURLPrefix)
	if !assetNameRe.MatchString(name) {
		return "", false
	}
	path = filepath.Join(dir, filepath.FromSlash(name))
	if !strings.HasPrefix(filepath.Clean(path), filepath.Clean(dir)+string(os.PathSeparator)) {
		return "", false
	}
	return path, true
}

// OpenAsset 按对外 URL 打开只读文件，并给出按扩展名推断的 Content-Type。
// 文件不存在或 URL 不合法返回错误，调用方据此回 404。
func OpenAsset(dir, url string) (*os.File, string, error) {
	path, ok := ResolveAsset(dir, url)
	if !ok {
		return nil, "", os.ErrNotExist
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, "", err
	}
	return f, AssetContentTypeOf(url), nil
}

// RemoveAsset 尽力删除 URL 对应的磁盘文件：URL 不合法或文件不存在都静默忽略，
// 只清理不阻断主流程（上层用于删除资源后的磁盘回收）。
func RemoveAsset(dir, url string) {
	path, ok := ResolveAsset(dir, url)
	if !ok {
		return
	}
	_ = os.Remove(path)
}

// AssetContentTypeOf 按对外 URL 扩展名给出静态访问的 Content-Type。
func AssetContentTypeOf(url string) string {
	switch {
	case strings.HasSuffix(url, ".png"):
		return "image/png"
	case strings.HasSuffix(url, ".jpg"), strings.HasSuffix(url, ".jpeg"):
		return "image/jpeg"
	case strings.HasSuffix(url, ".gif"):
		return "image/gif"
	case strings.HasSuffix(url, ".webp"):
		return "image/webp"
	case strings.HasSuffix(url, ".mp4"):
		return "video/mp4"
	case strings.HasSuffix(url, ".webm"):
		return "video/webm"
	case strings.HasSuffix(url, ".mp3"):
		return "audio/mpeg"
	case strings.HasSuffix(url, ".wav"):
		return "audio/wav"
	case strings.HasSuffix(url, ".ogg"):
		return "audio/ogg"
	default:
		return "application/octet-stream"
	}
}
