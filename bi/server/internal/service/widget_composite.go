package service

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/pkg/filestore"
	"bi/internal/repository"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
)

// compositeFilesDir 组合缩略图落盘目录。
var compositeFilesDir = filestore.CompositeDir

// MaxCompositeWidgets 单组合组件上限（轻量片段，严于模板 128）。
const MaxCompositeWidgets = 64

// CompositeWidgetItem 是组合内单个组件（相对坐标，DOC-04 §3.14）。
type CompositeWidgetItem struct {
	Type       string        `json:"type"`
	Name       string        `json:"name"`
	X          int           `json:"x"`
	Y          int           `json:"y"`
	W          int           `json:"w"`
	H          int           `json:"h"`
	Z          int           `json:"z"`
	Locked     bool          `json:"locked"`
	Hidden     bool          `json:"hidden"`
	Option     types.JSONRaw `json:"option"`
	DataConfig types.JSONRaw `json:"dataConfig"`
}

// CompositeItem 是组合列表项：不含 widgets，额外带 widgetCount（DOC-04 §3.14）。
type CompositeItem struct {
	ID          uint      `json:"id"`
	Name        string    `json:"name"`
	Category    string    `json:"category"`
	Width       int       `json:"width"`
	Height      int       `json:"height"`
	Thumb       string    `json:"thumb"`
	Remark      string    `json:"remark"`
	WidgetCount int       `json:"widgetCount"`
	CreatorID   uint      `json:"creatorId"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

// CompositeDetail 是组合详情：列表项 + 相对坐标组件。
type CompositeDetail struct {
	CompositeItem
	Widgets []CompositeWidgetItem `json:"widgets"`
}

// CompositeReq 是新建/修改组合的请求体。
type CompositeReq struct {
	Name     string                `json:"name"`
	Category string                `json:"category"`
	Thumb    string                `json:"thumb"`
	Remark   string                `json:"remark"`
	Widgets  []CompositeWidgetItem `json:"widgets"`
}

// CompositeQuery 是列表筛选入参。
type CompositeQuery struct {
	Keyword  string `form:"keyword"`
	Category string `form:"category"`
}

// CompositeService 负责组合组件的全部业务规则。
type CompositeService struct {
	composites *repository.CompositeRepo
	audit      AuditLogger
}

// WithAudit 注入审计记录器（装配期调用；nil 时审计静默跳过）。
func (s *CompositeService) WithAudit(audit AuditLogger) *CompositeService {
	s.audit = audit
	return s
}

// NewCompositeService 由 di 装配。
func NewCompositeService(composites *repository.CompositeRepo) *CompositeService {
	return &CompositeService{composites: composites}
}

func errCompositeNotFound() *errcode.BizError { return errcode.New(bizcode.B0523) }

// List 分页列表。
func (s *CompositeService) List(ctx context.Context, p pagex.Page, q CompositeQuery) (*pagex.PageResult[CompositeItem], error) {
	p.Normalize()
	rows, total, err := s.composites.List(ctx, p, repository.CompositeFilter{
		Keyword: q.Keyword, Category: q.Category,
	})
	if err != nil {
		return nil, errInternal("组合列表查询失败")
	}
	list := make([]CompositeItem, 0, len(rows))
	for i := range rows {
		list = append(list, toCompositeItem(&rows[i]))
	}
	out := pagex.NewPageResult(list, total, p)
	// 超出授权数量的部分不对外展示
	quota.ClipPage(ctx, quotaKeyComposite, &out, p)
	return &out, nil
}

// Categories 类别下拉。
func (s *CompositeService) Categories(ctx context.Context) ([]string, error) {
	out, err := s.composites.CategoryOptions(ctx)
	if err != nil {
		return nil, errInternal("组合类别查询失败")
	}
	return out, nil
}

// Get 组合详情。
func (s *CompositeService) Get(ctx context.Context, id uint) (*CompositeDetail, error) {
	row, err := s.composites.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("组合查询失败")
	}
	if row == nil {
		return nil, errCompositeNotFound()
	}
	return toCompositeDetail(row), nil
}

// Create 新建组合（widgets 绝对/相对坐标均可，后端归一化存储）。
func (s *CompositeService) Create(ctx context.Context, creatorID uint, req CompositeReq) (*CompositeDetail, error) {
	if fe := s.validateCompositeReq(ctx, req, 0); len(fe) > 0 {
		return nil, validationError(fe...)
	}
	normalized, w, h := normalizeCompositeWidgets(req.Widgets)
	if fe := validateCompositeWidgets(normalized); len(fe) > 0 {
		return nil, validationError(fe...)
	}

	row := &entity.BiWidgetComposite{
		Name: req.Name, Category: strings.TrimSpace(req.Category),
		Width: w, Height: h,
		Thumb: strings.TrimSpace(req.Thumb), Remark: req.Remark,
		CreatorID:   creatorID,
		WidgetsJSON: marshalCompositeWidgets(normalized),
	}
	if err := s.composites.Create(ctx, row); err != nil {
		return nil, errInternal("组合创建失败")
	}
	auditWrite(ctx, s.audit, ActCompositeCreate, "创建组合组件 id=%d name=%s", row.ID, row.Name)
	return toCompositeDetail(row), nil
}

// Update 修改组合：基本字段补丁语义；widgets 提供（非 nil）即整体替换并重新归一化。
func (s *CompositeService) Update(ctx context.Context, id uint, req CompositeReq) (*CompositeDetail, error) {
	cur, err := s.composites.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("组合查询失败")
	}
	if cur == nil {
		return nil, errCompositeNotFound()
	}
	if fe := s.validateCompositeReq(ctx, req, id); len(fe) > 0 {
		return nil, validationError(fe...)
	}
	cols := map[string]any{
		"name": req.Name, "category": strings.TrimSpace(req.Category),
		"thumb": strings.TrimSpace(req.Thumb), "remark": req.Remark,
	}
	if req.Widgets != nil {
		normalized, w, h := normalizeCompositeWidgets(req.Widgets)
		if fe := validateCompositeWidgets(normalized); len(fe) > 0 {
			return nil, validationError(fe...)
		}
		cols["widgets_json"] = marshalCompositeWidgets(normalized)
		cols["width"] = w
		cols["height"] = h
	}
	if err := s.composites.Update(ctx, id, cols); err != nil {
		return nil, errInternal("组合更新失败")
	}
	if cur.Thumb != "" && cur.Thumb != strings.TrimSpace(req.Thumb) {
		filestore.RemoveWithPrefix(compositeFilesDir, filestore.CompositeURLPrefix, cur.Thumb)
	}
	auditWrite(ctx, s.audit, ActCompositeUpdate, "更新组合组件 id=%d name=%s", id, req.Name)
	return s.Get(ctx, id)
}

// Delete 软删除组合。
func (s *CompositeService) Delete(ctx context.Context, id uint) error {
	row, err := s.composites.FindByID(ctx, id)
	if err != nil {
		return errInternal("组合查询失败")
	}
	if row == nil {
		return errCompositeNotFound()
	}
	deleted, err := s.composites.Delete(ctx, id)
	if err != nil {
		return errInternal("组合删除失败")
	}
	if !deleted {
		return errCompositeNotFound()
	}
	auditWrite(ctx, s.audit, ActCompositeDelete, "删除组合组件 id=%d name=%s", id, row.Name)
	return nil
}

// UploadThumb 上传组合缩略图（DOC-04 §3.14 #72）。
func (s *CompositeService) UploadThumb(ctx context.Context, id uint, content []byte) (string, error) {
	cur, err := s.composites.FindByID(ctx, id)
	if err != nil {
		return "", errInternal("组合查询失败")
	}
	if cur == nil {
		return "", errCompositeNotFound()
	}
	switch {
	case len(content) == 0:
		return "", validationError(FieldError{Field: "file", Message: "上传文件为空"})
	case len(content) > filestore.MaxImageBytes:
		return "", validationError(FieldError{Field: "file", Message: "图片不能超过 5MB"})
	}
	ext, err := filestore.DetectImageExt(content)
	if err != nil {
		return "", validationError(FieldError{Field: "file", Message: err.Error()})
	}
	url, err := filestore.SaveImageWithPrefix(compositeFilesDir, filestore.CompositeURLPrefix, content, ext)
	if err != nil {
		return "", errInternal("缩略图保存失败")
	}
	if err := s.composites.Update(ctx, id, map[string]any{"thumb": url}); err != nil {
		filestore.RemoveWithPrefix(compositeFilesDir, filestore.CompositeURLPrefix, url)
		return "", errInternal("组合更新失败")
	}
	if cur.Thumb != "" && cur.Thumb != url {
		filestore.RemoveWithPrefix(compositeFilesDir, filestore.CompositeURLPrefix, cur.Thumb)
	}
	return url, nil
}

func (s *CompositeService) validateCompositeReq(ctx context.Context, req CompositeReq, excludeID uint) []FieldError {
	var fe []FieldError
	add := func(field, msg string) { fe = append(fe, FieldError{Field: field, Message: msg}) }

	switch {
	case strings.TrimSpace(req.Name) == "":
		add("name", "组合名称不能为空")
	case len(strings.TrimSpace(req.Name)) > 128:
		add("name", "组合名称不能超过 128 个字符")
	}
	// Create 时 Widgets 必填（Update 允许 nil 表示不替换组件）。
	if req.Widgets != nil && len(req.Widgets) == 0 {
		add("widgets", "组合至少包含 1 个组件")
	}
	if len(req.Widgets) > MaxCompositeWidgets {
		add("widgets", "单组合最多包含 64 个组件")
	}
	if len(req.Category) > 64 {
		add("category", "类别不能超过 64 个字符")
	}
	thumb := strings.TrimSpace(req.Thumb)
	switch {
	case thumb == "":
	case len(thumb) > 255:
		add("thumb", "缩略图地址不能超过 255 个字符")
	case !strings.HasPrefix(thumb, filestore.CompositeURLPrefix):
		add("thumb", "缩略图地址不合法")
	}
	if len(req.Remark) > 255 {
		add("remark", "备注不能超过 255 个字符")
	}
	if name := strings.TrimSpace(req.Name); name != "" {
		if n, err := s.composites.CountByName(ctx, name, excludeID); err != nil {
			add("name", "名称查重失败")
		} else if n > 0 {
			add("name", "组合名称已存在")
		}
	}
	return fe
}

// validateCompositeWidgets 复用组件静态校验（相对坐标同样要求非负与最小边）。
func validateCompositeWidgets(items []CompositeWidgetItem) []FieldError {
	var fe []FieldError
	for i := range items {
		fe = append(fe, validateWidgetFields(i, WidgetItem{
			Type: items[i].Type, Name: items[i].Name,
			X: items[i].X, Y: items[i].Y, W: items[i].W, H: items[i].H, Z: items[i].Z,
			Locked: items[i].Locked, Hidden: items[i].Hidden,
			Option: items[i].Option, DataConfig: items[i].DataConfig,
		})...)
	}
	return fe
}

// normalizeCompositeWidgets 把组件数组归一化为相对坐标：minX/minY 置零，z 按数组下标重排。
// 返回归一化数组与包围盒宽高（右下最大值）。
func normalizeCompositeWidgets(items []CompositeWidgetItem) ([]CompositeWidgetItem, int, int) {
	if len(items) == 0 {
		return nil, 0, 0
	}
	minX, minY := items[0].X, items[0].Y
	for i := range items {
		if items[i].X < minX {
			minX = items[i].X
		}
		if items[i].Y < minY {
			minY = items[i].Y
		}
	}
	out := make([]CompositeWidgetItem, len(items))
	maxR, maxB := 0, 0
	for i := range items {
		out[i] = items[i]
		out[i].X -= minX
		out[i].Y -= minY
		out[i].Z = i + 1
		if r := out[i].X + out[i].W; r > maxR {
			maxR = r
		}
		if b := out[i].Y + out[i].H; b > maxB {
			maxB = b
		}
	}
	return out, maxR, maxB
}

func marshalCompositeWidgets(items []CompositeWidgetItem) types.JSONRaw {
	if len(items) == 0 {
		return types.JSONRaw("[]")
	}
	buf, err := json.Marshal(items)
	if err != nil {
		return types.JSONRaw("[]")
	}
	return types.JSONRaw(buf)
}

func unmarshalCompositeWidgets(raw types.JSONRaw) []CompositeWidgetItem {
	if raw.IsEmpty() {
		return nil
	}
	var out []CompositeWidgetItem
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil
	}
	return out
}

func toCompositeItem(c *entity.BiWidgetComposite) CompositeItem {
	return CompositeItem{
		ID: c.ID, Name: c.Name, Category: c.Category,
		Width: c.Width, Height: c.Height,
		Thumb: c.Thumb, Remark: c.Remark,
		WidgetCount: len(unmarshalCompositeWidgets(c.WidgetsJSON)),
		CreatorID:   c.CreatorID, CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
	}
}

func toCompositeDetail(c *entity.BiWidgetComposite) *CompositeDetail {
	items := unmarshalCompositeWidgets(c.WidgetsJSON)
	if items == nil {
		items = []CompositeWidgetItem{}
	}
	return &CompositeDetail{CompositeItem: toCompositeItem(c), Widgets: items}
}
