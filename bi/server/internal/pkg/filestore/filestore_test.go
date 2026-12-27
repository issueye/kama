package filestore_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"bi/internal/pkg/filestore"
)

func pngBytes() []byte { return append([]byte("\x89PNG\r\n\x1a\n"), 0x00, 0x00, 0x00, 0x0D) }
func jpgBytes() []byte { return []byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10} }
func gifBytes() []byte { return []byte("GIF89a\x01\x00\x01\x00") }
func webpBytes() []byte {
	return []byte("RIFF\x24\x00\x00\x00WEBPVP8 \x0A\x00\x00\x00")
}

func TestDetectImageExt(t *testing.T) {
	cases := []struct {
		name    string
		content []byte
		want    string
		wantErr error
	}{
		{"png", pngBytes(), "png", nil},
		{"jpg", jpgBytes(), "jpg", nil},
		{"gif", gifBytes(), "gif", nil},
		{"webp", webpBytes(), "webp", nil},
		{"文本伪装成图片", []byte("<html><body>hi</body></html>"), "", filestore.ErrNotImage},
		{"空文件", nil, "", filestore.ErrNotImage},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := filestore.DetectImageExt(tc.content)
			if got != tc.want {
				t.Fatalf("DetectImageExt = %q, 期望 %q", got, tc.want)
			}
			if tc.wantErr != nil && err != tc.wantErr {
				t.Fatalf("err = %v, 期望 %v", err, tc.wantErr)
			}
		})
	}
}

func TestSaveImageAndOpenRoundtrip(t *testing.T) {
	dir := t.TempDir()
	url, err := filestore.SaveImage(dir, pngBytes(), "png")
	if err != nil {
		t.Fatalf("SaveImage 失败: %v", err)
	}
	if !strings.HasPrefix(url, filestore.URLPrefix) || !strings.HasSuffix(url, ".png") {
		t.Fatalf("URL 形态不合法: %q", url)
	}

	f, contentType, err := filestore.Open(dir, url)
	if err != nil {
		t.Fatalf("Open 失败: %v", err)
	}
	defer f.Close()
	if contentType != "image/png" {
		t.Fatalf("Content-Type = %q, 期望 image/png", contentType)
	}
	got := make([]byte, len(pngBytes()))
	if _, err := f.Read(got); err != nil {
		t.Fatalf("回读失败: %v", err)
	}
	if string(got) != string(pngBytes()) {
		t.Fatal("回读内容与写入不一致")
	}
}

func TestResolveRejectsUnsafeURL(t *testing.T) {
	dir := t.TempDir()
	unsafe := []string{
		"https://evil.com/x.png",
		"http://localhost/a.png",
		"/api/files/screen/../../secrets.txt",
		"/api/files/screen/..%2f..%2fevil.png",
		"/api/files/screen/not-a-uuid.png",
		"/api/files/screen/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.bat",
		"/api/files/screen/",
		"",
	}
	for _, url := range unsafe {
		if path, ok := filestore.Resolve(dir, url); ok {
			t.Fatalf("URL %q 不应放行, 得到 path %q", url, path)
		}
	}

	good, err := filestore.SaveImage(dir, pngBytes(), "png")
	if err != nil {
		t.Fatalf("SaveImage 失败: %v", err)
	}
	path, ok := filestore.Resolve(dir, good)
	if !ok {
		t.Fatalf("合法 URL %q 被拒绝", good)
	}
	if !strings.HasPrefix(filepath.Clean(path), filepath.Clean(dir)) {
		t.Fatalf("路径 %q 越出目录 %q", path, dir)
	}
}

func TestRemoveDeletesFileAndIgnoresInvalidURL(t *testing.T) {
	dir := t.TempDir()
	url, err := filestore.SaveImage(dir, pngBytes(), "png")
	if err != nil {
		t.Fatalf("SaveImage 失败: %v", err)
	}
	path, ok := filestore.Resolve(dir, url)
	if !ok {
		t.Fatal("合法 URL 被拒绝")
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("文件应存在: %v", err)
	}

	filestore.Remove(dir, url)
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("删除后文件不应存在, stat err = %v", err)
	}

	// 非法 URL 与不存在文件都必须静默忽略，不得 panic。
	filestore.Remove(dir, "https://evil.com/x.png")
	filestore.Remove(dir, filestore.URLPrefix+"00000000-0000-0000-0000-000000000000.png")
}

func TestContentTypeOf(t *testing.T) {
	cases := map[string]string{
		filestore.URLPrefix + "00000000-0000-0000-0000-000000000000.png":  "image/png",
		filestore.URLPrefix + "00000000-0000-0000-0000-000000000000.jpg":  "image/jpeg",
		filestore.URLPrefix + "00000000-0000-0000-0000-000000000000.jpeg": "image/jpeg",
		filestore.URLPrefix + "00000000-0000-0000-0000-000000000000.gif":  "image/gif",
		filestore.URLPrefix + "00000000-0000-0000-0000-000000000000.webp": "image/webp",
		filestore.URLPrefix + "00000000-0000-0000-0000-000000000000.svg":  "application/octet-stream",
	}
	for url, want := range cases {
		if got := filestore.ContentTypeOf(url); got != want {
			t.Fatalf("ContentTypeOf(%q) = %q, 期望 %q", url, got, want)
		}
	}
}
