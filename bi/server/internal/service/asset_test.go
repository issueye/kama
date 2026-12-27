package service_test

import (
	"context"
	"os"
	"strings"
	"testing"

	"bi/internal/pkg/filestore"
	"bi/internal/repository"
	"bi/internal/service"
	"bi/internal/testutil"
	"kama/backend/pkg/pagex"
)

// setupAsset 建独立 SQLite + 真实仓储：资源 service 的规则全部走真库验证。
// 图片上限 1MB / 媒体上限 2MB，用小上限就能验证超限拦截，不必造大文件。
func setupAsset(t *testing.T) (context.Context, *service.AssetService) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	repo := repository.NewAssetRepo(db)
	return context.Background(), service.NewAssetService(repo, 1, 2)
}

func mp4Upload() []byte {
	return append([]byte("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"), 0x01, 0x02)
}

func webmUpload() []byte { return []byte{0x1A, 0x45, 0xDF, 0xA3, 0x01, 0x02, 0x03} }

func TestAssetUploadDetectsKindByMagic(t *testing.T) {
	ctx, svc := setupAsset(t)
	t.Chdir(t.TempDir()) // assetFilesDir 是相对路径，chdir 后落盘隔离进临时目录

	cases := []struct {
		name    string
		content []byte
		kind    string
		mime    string
	}{
		{"png 图片", pngUpload(), "image", "image/png"},
		{"mp4 视频", mp4Upload(), "video", "video/mp4"},
		{"webm 视频", webmUpload(), "video", "video/webm"},
		{"mp3 音频（ID3）", append([]byte("ID3\x03\x00\x00\x00\x00\x00\x00"), 0x01), "audio", "audio/mpeg"},
		{"wav 音频", append([]byte("RIFF\x24\x00\x00\x00WAVE"), 0x01), "audio", "audio/wav"},
		{"ogg 音频", append([]byte("OggS\x02\x00\x00\x00"), 0x01), "audio", "audio/ogg"},
	}
	for _, tc := range cases {
		out, err := svc.Upload(ctx, 1, "主播素材", "", tc.content)
		if err != nil {
			t.Fatalf("%s 上传失败: %v", tc.name, err)
		}
		if out.Kind != tc.kind || out.MimeType != tc.mime {
			t.Errorf("%s 判定为 %s/%s，期望 %s/%s", tc.name, out.Kind, out.MimeType, tc.kind, tc.mime)
		}
		if !strings.HasPrefix(out.URL, filestore.AssetURLPrefix) {
			t.Errorf("%s URL 形态不合法: %q", tc.name, out.URL)
		}
		if out.Name != "主播素材" {
			t.Errorf("显示名应取原始名去扩展名，实际 %q", out.Name)
		}
	}
}

func TestAssetUploadRejectsBadInput(t *testing.T) {
	ctx, svc := setupAsset(t)
	t.Chdir(t.TempDir())

	// 文本伪装成媒体：魔数判定拦截。
	if _, err := svc.Upload(ctx, 1, "fake.png", "", []byte("<html>fake</html>")); bizCode(t, err) != "A0100" {
		t.Fatalf("非媒体文件应返回 A0100, 实际 %v", err)
	}
	// 空文件。
	if _, err := svc.Upload(ctx, 1, "empty.png", "", nil); bizCode(t, err) != "A0100" {
		t.Fatalf("空文件应返回 A0100, 实际 %v", err)
	}

	// 图片超图片上限（1MB），即使仍在媒体上限内也拦截。
	bigImage := append(pngUpload(), make([]byte, svc.MaxImageBytes())...)
	if _, err := svc.Upload(ctx, 1, "big.png", "", bigImage); bizCode(t, err) != "A0100" {
		t.Fatalf("超限图片应返回 A0100, 实际 %v", err)
	}
	if !hasField(fieldErrorsOf(t, errAsset(t, svc, bigImage)), "file") {
		t.Fatal("超限错误应定位到 file 字段")
	}

	// 视频超媒体上限（2MB）。
	bigVideo := append(mp4Upload(), make([]byte, svc.MaxMediaBytes())...)
	if _, err := svc.Upload(ctx, 1, "big.mp4", "", bigVideo); bizCode(t, err) != "A0100" {
		t.Fatalf("超限视频应返回 A0100, 实际 %v", err)
	}
}

// errAsset 独立触发一次上传错误，供 fieldErrorsOf 取 data 用。
func errAsset(t *testing.T, svc *service.AssetService, content []byte) error {
	t.Helper()
	_, err := svc.Upload(context.Background(), 1, "big.png", "", content)
	return err
}

func TestAssetListFilterAndRename(t *testing.T) {
	ctx, svc := setupAsset(t)
	t.Chdir(t.TempDir())

	if _, err := svc.Upload(ctx, 1, "logo.png", "", pngUpload()); err != nil {
		t.Fatalf("上传 logo 失败: %v", err)
	}
	video, err := svc.Upload(ctx, 1, "宣传片.mp4", "", mp4Upload())
	if err != nil {
		t.Fatalf("上传视频失败: %v", err)
	}

	// 关键词过滤。
	byKw, err := svc.List(ctx, pagex.Page{Page: 1, PageSize: 10}, service.AssetQuery{Keyword: "logo"})
	if err != nil {
		t.Fatalf("列表失败: %v", err)
	}
	if byKw.Total != 1 || byKw.List[0].Name != "logo" {
		t.Fatalf("关键词过滤应只剩 logo, 实际 total=%d", byKw.Total)
	}

	// 类型过滤。
	byKind, err := svc.List(ctx, pagex.Page{Page: 1, PageSize: 10}, service.AssetQuery{Kind: "video"})
	if err != nil {
		t.Fatalf("列表失败: %v", err)
	}
	if byKind.Total != 1 || byKind.List[0].ID != video.ID {
		t.Fatalf("kind=video 应只剩刚上传的视频, 实际 total=%d", byKind.Total)
	}

	// 重命名。
	renamed, err := svc.Rename(ctx, video.ID, "主宣传片")
	if err != nil {
		t.Fatalf("重命名失败: %v", err)
	}
	if renamed.Name != "主宣传片" || renamed.URL != video.URL {
		t.Fatalf("重命名不应改变 URL: %+v", renamed)
	}

	// 重命名校验。
	if _, err := svc.Rename(ctx, video.ID, " "); bizCode(t, err) != "A0100" {
		t.Fatalf("空白名称应返回 A0100, 实际 %v", err)
	}
	if _, err := svc.Rename(ctx, 999999, "x"); bizCode(t, err) != "B0524" {
		t.Fatalf("资源不存在应返回 B0524, 实际 %v", err)
	}
}

func TestAssetDeleteRecyclesFile(t *testing.T) {
	ctx, svc := setupAsset(t)
	t.Chdir(t.TempDir())

	out, err := svc.Upload(ctx, 1, "待删除.png", "", pngUpload())
	if err != nil {
		t.Fatalf("上传失败: %v", err)
	}
	path, ok := filestore.ResolveAsset(filestore.AssetDir, out.URL)
	if !ok {
		t.Fatalf("URL %q 解析失败", out.URL)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("落盘文件应存在: %v", err)
	}

	if err := svc.Delete(ctx, out.ID); err != nil {
		t.Fatalf("删除失败: %v", err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("磁盘文件应被回收, stat err = %v", err)
	}
	// 删除后列表为空，再删同一 id 回 B0524。
	list, err := svc.List(ctx, pagex.Page{Page: 1, PageSize: 10}, service.AssetQuery{})
	if err != nil {
		t.Fatalf("列表失败: %v", err)
	}
	if list.Total != 0 {
		t.Fatalf("删除后应无残留记录, total=%d", list.Total)
	}
	if err := svc.Delete(ctx, out.ID); bizCode(t, err) != "B0524" {
		t.Fatalf("重复删除应返回 B0524, 实际 %v", err)
	}
}
