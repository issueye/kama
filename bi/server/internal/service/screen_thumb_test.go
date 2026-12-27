package service_test

import (
	"os"
	"strings"
	"testing"

	"bi/internal/model/entity"
	"bi/internal/pkg/filestore"
	"bi/internal/service"
)

func pngUpload() []byte { return append([]byte("\x89PNG\r\n\x1a\n"), 0x00, 0x00, 0x00, 0x0D) }

func TestScreenThumbValidation(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	row := mustScreen(t, ctx, svc, "简介图校验")

	// 外链与任意 URL 一律拒绝：thumb 只接受本服务上传产物。
	_, err := svc.Update(ctx, row.ID, service.ScreenReq{Name: row.Name, Thumb: "https://evil.com/x.png"})
	if bizCode(t, err) != "A0100" {
		t.Fatalf("外链 thumb 应返回 A0100, 实际 %v", err)
	}
	if !hasField(fieldErrorsOf(t, err), "thumb") {
		t.Fatalf("错误应定位到 thumb 字段, 实际 %v", fieldErrorsOf(t, err))
	}

	// 本服务形态放行并持久化；空白同样放行（视为未设置）。
	good := filestore.URLPrefix + "00000000-0000-0000-0000-000000000000.png"
	if _, err := svc.Update(ctx, row.ID, service.ScreenReq{Name: row.Name, Thumb: good}); err != nil {
		t.Fatalf("合法 thumb 更新失败: %v", err)
	}
	if _, err := svc.Update(ctx, row.ID, service.ScreenReq{Name: row.Name, Thumb: " "}); err != nil {
		t.Fatalf("空白 thumb 应按未设置放行: %v", err)
	}
}

func TestScreenUploadThumbLifecycle(t *testing.T) {
	ctx, svc, _, db := setupScreen(t)
	t.Chdir(t.TempDir()) // screenFilesDir 是相对路径，chdir 后落盘隔离进临时目录
	row := mustScreen(t, ctx, svc, "简介图生命周期")

	url1, err := svc.UploadThumb(ctx, row.ID, pngUpload())
	if err != nil {
		t.Fatalf("UploadThumb 失败: %v", err)
	}
	if !strings.HasPrefix(url1, filestore.URLPrefix) {
		t.Fatalf("URL 形态不合法: %q", url1)
	}
	var cur entity.BiScreen
	if err := db.First(&cur, row.ID).Error; err != nil {
		t.Fatalf("查库失败: %v", err)
	}
	if cur.Thumb != url1 {
		t.Fatalf("thumb 列 = %q, 期望 %q", cur.Thumb, url1)
	}
	oldPath, ok := filestore.Resolve(filestore.ScreenDir, url1)
	if !ok {
		t.Fatalf("URL %q 解析失败", url1)
	}

	// 再次上传：新文件落盘，旧文件被回收。
	url2, err := svc.UploadThumb(ctx, row.ID, pngUpload())
	if err != nil {
		t.Fatalf("第二次 UploadThumb 失败: %v", err)
	}
	if url2 == url1 {
		t.Fatal("两次上传不应产生相同文件名")
	}
	if _, err := os.Stat(oldPath); !os.IsNotExist(err) {
		t.Fatalf("旧图文件应被清理, stat err = %v", err)
	}

	// Update 清空 thumb：引用置空并删除磁盘文件。
	if _, err := svc.Update(ctx, row.ID, service.ScreenReq{Name: row.Name}); err != nil {
		t.Fatalf("清空 thumb 失败: %v", err)
	}
	if err := db.First(&cur, row.ID).Error; err != nil {
		t.Fatalf("查库失败: %v", err)
	}
	if cur.Thumb != "" {
		t.Fatalf("thumb 列应已清空, 实际 %q", cur.Thumb)
	}
}

func TestScreenUploadThumbRejectsBadInput(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	t.Chdir(t.TempDir())
	row := mustScreen(t, ctx, svc, "简介图非法输入")

	// 文本伪装成图片：魔数判定拦截。
	_, err := svc.UploadThumb(ctx, row.ID, []byte("<html>fake</html>"))
	if bizCode(t, err) != "A0100" {
		t.Fatalf("非图片应返回 A0100, 实际 %v", err)
	}
	if !hasField(fieldErrorsOf(t, err), "file") {
		t.Fatalf("错误应定位到 file 字段, 实际 %v", fieldErrorsOf(t, err))
	}

	// 超 5MB 拦截。
	big := make([]byte, filestore.MaxImageBytes+1)
	if _, err := svc.UploadThumb(ctx, row.ID, big); bizCode(t, err) != "A0100" {
		t.Fatalf("超限图片应返回 A0100, 实际 %v", err)
	}

	// 大屏不存在：B0520。
	if _, err := svc.UploadThumb(ctx, 999999, pngUpload()); bizCode(t, err) != "B0520" {
		t.Fatalf("大屏不存在应返回 B0520, 实际 %v", err)
	}
}
