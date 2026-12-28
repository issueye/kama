package service

import (
	"context"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"bi/internal/pkg/filestore"
	"bi/internal/repository"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
)

// assetFilesDir 资源文件落盘目录（包级 var：测试用 t.Chdir 与赋值替换隔离真实磁盘）。
var assetFilesDir = filestore.AssetDir

// AssetService 负责资源管理的全部业务规则（DOC-04 §3.15）。
type AssetService struct {
	assets     *repository.AssetRepo
	maxImageMB int
	maxMediaMB int
	audit      AuditLogger
}

// WithAudit 注入审计记录器（装配期调用；nil 时审计静默跳过）。
func (s *AssetService) WithAudit(audit AuditLogger) *AssetService {
	s.audit = audit
	return s
}

// NewAssetService 由 di 装配；大小上限取自 resource 配置段（<=0 时回落保守默认）。
func NewAssetService(assets *repository.AssetRepo, maxImageMB, maxMediaMB int) *AssetService {
	if maxImageMB <= 0 {
		maxImageMB = 10
	}
	if maxMediaMB <= 0 {
		maxMediaMB = 200
	}
	return &AssetService{assets: assets, maxImageMB: maxImageMB, maxMediaMB: maxMediaMB}
}

// MaxImageBytes / MaxMediaBytes 供 handler 在读取 multipart 前先做体积拦截。
func (s *AssetService) MaxImageBytes() int64 { return int64(s.maxImageMB) << 20 }
func (s *AssetService) MaxMediaBytes() int64 { return int64(s.maxMediaMB) << 20 }

func errAssetNotFound() *errcode.BizError { return errcode.New(bizcode.B0524) }

// AssetItem 是资源列表项（DOC-04 §3.15）。
type AssetItem struct {
	ID        uint      `json:"id"`
	Name      string    `json:"name"`
	FileName  string    `json:"fileName"`
	Kind      string    `json:"kind"`
	MimeType  string    `json:"mimeType"`
	Size      int64     `json:"size"`
	URL       string    `json:"url"`
	CreatorID uint      `json:"creatorId"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// AssetQuery 是列表筛选入参（与 pagex.Page 一并由 handler 绑定）。
type AssetQuery struct {
	Keyword string `form:"keyword"`
	Kind    string `form:"kind"`
}

// AssetRenameReq 是重命名请求体（PUT /api/assets/{id}）。
type AssetRenameReq struct {
	Name string `json:"name"`
}

// List 分页列表（keyword 命中 name、kind 精确筛选）。
func (s *AssetService) List(ctx context.Context, p pagex.Page, q AssetQuery) (*pagex.PageResult[AssetItem], error) {
	p.Normalize()
	rows, total, err := s.assets.List(ctx, p, repository.AssetFilter{
		Keyword: q.Keyword, Kind: strings.TrimSpace(q.Kind),
	})
	if err != nil {
		return nil, errInternal("资源列表查询失败")
	}
	list := make([]AssetItem, 0, len(rows))
	for i := range rows {
		list = append(list, toAssetItem(&rows[i]))
	}
	out := pagex.NewPageResult(list, total, p)
	return &out, nil
}

// Upload 上传资源：魔数判定类型 → UUID 落盘 → 建行。
// explicitName 非空时覆盖显示名，否则取原始文件名去扩展名；
// content 已由 handler 按 maxBytes 截断读取，这里做最终校验（空文件 / 超限 / 类型）。
func (s *AssetService) Upload(ctx context.Context, creatorID uint, originalName, explicitName string, content []byte) (*AssetItem, error) {
	switch {
	case len(content) == 0:
		return nil, validationError(FieldError{Field: "file", Message: "上传文件为空"})
	case int64(len(content)) > s.MaxMediaBytes():
		return nil, validationError(FieldError{Field: "file", Message: "文件不能超过 " + strconv.Itoa(s.maxMediaMB) + "MB"})
	}

	kind, ext, mimeType, err := filestore.DetectMediaKind(content)
	if err != nil {
		return nil, validationError(FieldError{Field: "file", Message: err.Error()})
	}
	if kind == filestore.KindImage && int64(len(content)) > s.MaxImageBytes() {
		return nil, validationError(FieldError{Field: "file", Message: "图片不能超过 " + strconv.Itoa(s.maxImageMB) + "MB"})
	}

	// 资源存储配额（assetStorageMB）：现有总量 + 本次上传不得超授权上限。
	// 计数失败按 fail-closed 拒绝上传，不静默放行。
	if entitlementEnforced(ctx) {
		used, err := s.assets.SumSize(ctx)
		if err != nil {
			return nil, errInternal("资源存储用量统计失败")
		}
		if err := checkAssetStorage(ctx, used, int64(len(content))); err != nil {
			return nil, err
		}
	}

	name := strings.TrimSpace(explicitName)
	if name == "" {
		name = sanitizeAssetName(originalName)
	}
	if name == "" {
		name = assetFallbackName(kind)
	}
	if len([]rune(name)) > 128 {
		name = string([]rune(name)[:128])
	}

	url, err := filestore.SaveAsset(assetFilesDir, content, ext)
	if err != nil {
		return nil, errInternal("资源保存失败")
	}

	row := &entity.BiAsset{
		Name:      name,
		FileName:  assetFileNameOf(url),
		Kind:      string(kind),
		MimeType:  mimeType,
		Size:      int64(len(content)),
		URL:       url,
		CreatorID: creatorID,
	}
	if err := s.assets.Create(ctx, row); err != nil {
		filestore.RemoveAsset(assetFilesDir, url)
		return nil, errInternal("资源记录写入失败")
	}
	auditWrite(ctx, s.audit, ActAssetUpload, "上传素材 id=%d name=%s kind=%s size=%d", row.ID, row.Name, row.Kind, row.Size)
	item := toAssetItem(row)
	return &item, nil
}

// Rename 重命名资源显示名（不影响落盘文件与 URL）。
func (s *AssetService) Rename(ctx context.Context, id uint, name string) (*AssetItem, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, validationError(FieldError{Field: "name", Message: "资源名称不能为空"})
	}
	if len([]rune(name)) > 128 {
		return nil, validationError(FieldError{Field: "name", Message: "资源名称不能超过 128 个字符"})
	}
	cur, err := s.assets.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("资源查询失败")
	}
	if cur == nil {
		return nil, errAssetNotFound()
	}
	if err := s.assets.Update(ctx, id, map[string]any{"name": name}); err != nil {
		return nil, errInternal("资源重命名失败")
	}
	auditWrite(ctx, s.audit, ActAssetRename, "重命名素材 id=%d name=%s", id, name)
	return s.Get(ctx, id)
}

// Get 资源详情。
func (s *AssetService) Get(ctx context.Context, id uint) (*AssetItem, error) {
	row, err := s.assets.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("资源查询失败")
	}
	if row == nil {
		return nil, errAssetNotFound()
	}
	item := toAssetItem(row)
	return &item, nil
}

// Delete 软删记录并尽力回收磁盘文件。
func (s *AssetService) Delete(ctx context.Context, id uint) error {
	row, err := s.assets.FindByID(ctx, id)
	if err != nil {
		return errInternal("资源查询失败")
	}
	if row == nil {
		return errAssetNotFound()
	}
	deleted, err := s.assets.Delete(ctx, id)
	if err != nil {
		return errInternal("资源删除失败")
	}
	if !deleted {
		return errAssetNotFound()
	}
	filestore.RemoveAsset(assetFilesDir, row.URL)
	auditWrite(ctx, s.audit, ActAssetDelete, "删除素材 id=%d name=%s", id, row.Name)
	return nil
}

func toAssetItem(a *entity.BiAsset) AssetItem {
	return AssetItem{
		ID: a.ID, Name: a.Name, FileName: a.FileName,
		Kind: a.Kind, MimeType: a.MimeType, Size: a.Size,
		URL: a.URL, CreatorID: a.CreatorID,
		CreatedAt: a.CreatedAt, UpdatedAt: a.UpdatedAt,
	}
}

// sanitizeAssetName 从原始文件名提取安全显示名：去目录、去扩展名、去控制字符。
func sanitizeAssetName(original string) string {
	base := filepath.Base(strings.TrimSpace(original))
	base = strings.TrimSuffix(base, filepath.Ext(base))
	var b strings.Builder
	for _, r := range base {
		if unicode.IsControl(r) {
			continue
		}
		b.WriteRune(r)
	}
	return strings.TrimSpace(b.String())
}

// assetFallbackName 原始名不可用时按类型兜底命名。
func assetFallbackName(kind filestore.MediaKind) string {
	switch kind {
	case filestore.KindVideo:
		return "视频资源"
	case filestore.KindAudio:
		return "音频资源"
	default:
		return "图片资源"
	}
}

// assetFileNameOf 从对外 URL 取落盘文件名（URL 恒为 AssetURLPrefix + 文件名）。
func assetFileNameOf(url string) string {
	return strings.TrimPrefix(url, filestore.AssetURLPrefix)
}
