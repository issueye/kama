package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/pkg/filestore"
	"bi/internal/repository"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
)

// templateFilesDir 模板缩略图落盘目录：与大屏简介图同安全模型、分目录隔离。
var templateFilesDir = filestore.TemplateDir

// TemplateWidgetItem 是模板内单个组件快照：与 WidgetItem 同构但无 screenId（DOC-04 §3.13）。
type TemplateWidgetItem struct {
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

// TemplateItem 是模板列表项：不含 widgets，额外带 widgetCount（DOC-04 §3.13）。
type TemplateItem struct {
	ID              uint      `json:"id"`
	Name            string    `json:"name"`
	Category        string    `json:"category"`
	Width           int       `json:"width"`
	Height          int       `json:"height"`
	BgColor         string    `json:"bgColor"`
	BgImage         string    `json:"bgImage"`
	Thumb           string    `json:"thumb"`
	FitMode         string    `json:"fitMode"`
	Theme           string    `json:"theme"`
	RefreshInterval int       `json:"refreshInterval"`
	Remark          string    `json:"remark"`
	WidgetCount     int       `json:"widgetCount"`
	CreatorID       uint      `json:"creatorId"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

// TemplateDetail 是模板详情：列表项 + 组件快照（z 升序）。
type TemplateDetail struct {
	TemplateItem
	Widgets []TemplateWidgetItem `json:"widgets"`
}

// TemplateReq 是新建/修改模板的请求体（widgets 缺省空数组）。
type TemplateReq struct {
	Name            string               `json:"name"`
	Category        string               `json:"category"`
	Width           int                  `json:"width"`
	Height          int                  `json:"height"`
	BgColor         string               `json:"bgColor"`
	BgImage         string               `json:"bgImage"`
	Thumb           string               `json:"thumb"`
	FitMode         string               `json:"fitMode"`
	Theme           string               `json:"theme"`
	RefreshInterval int                  `json:"refreshInterval"`
	Remark          string               `json:"remark"`
	Widgets         []TemplateWidgetItem `json:"widgets"`
}

// TemplateQuery 是列表筛选入参。
type TemplateQuery struct {
	Keyword  string `form:"keyword"`
	Category string `form:"category"`
	Theme    string `form:"theme"`
}

// TemplateFromScreenReq 是从大屏另存为模板的请求体（DOC-04 §3.13 #62）。
type TemplateFromScreenReq struct {
	Name     string `json:"name"`
	Category string `json:"category"`
	Remark   string `json:"remark"`
}

// TemplateCreateScreenReq 是用模板新建大屏的请求体（DOC-04 §3.13 #63）。
type TemplateCreateScreenReq struct {
	Name string `json:"name"`
}

// TemplateService 负责设计模板的全部业务规则。
type TemplateService struct {
	templates *repository.TemplateRepo
	screens   *repository.ScreenRepo
	widgets   *repository.WidgetRepo
	audit     AuditLogger
}

// WithAudit 注入审计记录器（装配期调用；nil 时审计静默跳过）。
func (s *TemplateService) WithAudit(audit AuditLogger) *TemplateService {
	s.audit = audit
	return s
}

// NewTemplateService 由 di 装配。
func NewTemplateService(templates *repository.TemplateRepo, screens *repository.ScreenRepo, widgets *repository.WidgetRepo) *TemplateService {
	return &TemplateService{templates: templates, screens: screens, widgets: widgets}
}

func errTemplateNotFound() *errcode.BizError { return errcode.New(bizcode.B0522) }

// List 分页列表，widgetCount 由快照数组长度得出（无需联表）。
func (s *TemplateService) List(ctx context.Context, p pagex.Page, q TemplateQuery) (*pagex.PageResult[TemplateItem], error) {
	p.Normalize()
	rows, total, err := s.templates.List(ctx, p, repository.TemplateFilter{
		Keyword: q.Keyword, Category: q.Category, Theme: q.Theme,
	})
	if err != nil {
		return nil, errInternal("模板列表查询失败")
	}
	list := make([]TemplateItem, 0, len(rows))
	for i := range rows {
		list = append(list, toTemplateItem(&rows[i]))
	}
	out := pagex.NewPageResult(list, total, p)
	// 超出授权数量的部分不对外展示
	quota.ClipPage(ctx, quotaKeyTemplate, &out, p)
	return &out, nil
}

// Categories 类别下拉。
func (s *TemplateService) Categories(ctx context.Context) ([]string, error) {
	out, err := s.templates.CategoryOptions(ctx)
	if err != nil {
		return nil, errInternal("模板类别查询失败")
	}
	return out, nil
}

// Get 模板详情（含组件快照）。
func (s *TemplateService) Get(ctx context.Context, id uint) (*TemplateDetail, error) {
	row, err := s.templates.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("模板查询失败")
	}
	if row == nil {
		return nil, errTemplateNotFound()
	}
	return toTemplateDetail(row), nil
}

// Create 新建空白模板（widgets 缺省空数组）。
func (s *TemplateService) Create(ctx context.Context, creatorID uint, req TemplateReq) (*TemplateDetail, error) {
	if fe := s.validateTemplateReq(ctx, req, 0); len(fe) > 0 {
		return nil, validationError(fe...)
	}
	if fe := validateTemplateWidgets(req.Widgets); len(fe) > 0 {
		return nil, validationError(fe...)
	}
	if err := checkMinRefreshSec(ctx, req.RefreshInterval); err != nil {
		return nil, err
	}
	if err := checkWidgetsPerScreen(ctx, len(req.Widgets)); err != nil {
		return nil, err
	}

	row := &entity.BiScreenTemplate{
		Name: req.Name, Category: strings.TrimSpace(req.Category),
		Width: templateCanvasWidth(req.Width), Height: templateCanvasHeight(req.Height),
		BgColor: req.BgColor, BgImage: req.BgImage, Thumb: strings.TrimSpace(req.Thumb),
		FitMode: templateFitMode(req.FitMode), Theme: templateTheme(req.Theme),
		RefreshInterval: req.RefreshInterval, Remark: req.Remark,
		CreatorID:   creatorID,
		WidgetsJSON: marshalTemplateWidgets(req.Widgets),
	}
	if err := s.templates.Create(ctx, row); err != nil {
		return nil, errInternal("模板创建失败")
	}
	auditWrite(ctx, s.audit, ActTemplateCreate, "创建模板 id=%d name=%s", row.ID, row.Name)
	return toTemplateDetail(row), nil
}

// Update 修改模板：全字段补丁语义；widgets 提供（非 nil）即整体替换。
func (s *TemplateService) Update(ctx context.Context, id uint, req TemplateReq) (*TemplateDetail, error) {
	cur, err := s.templates.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("模板查询失败")
	}
	if cur == nil {
		return nil, errTemplateNotFound()
	}
	if fe := s.validateTemplateReq(ctx, req, id); len(fe) > 0 {
		return nil, validationError(fe...)
	}
	if req.Widgets != nil {
		if fe := validateTemplateWidgets(req.Widgets); len(fe) > 0 {
			return nil, validationError(fe...)
		}
		if err := checkWidgetsPerScreen(ctx, len(req.Widgets)); err != nil {
			return nil, err
		}
	}
	if err := checkMinRefreshSec(ctx, req.RefreshInterval); err != nil {
		return nil, err
	}
	cols := map[string]any{
		"name": req.Name, "category": strings.TrimSpace(req.Category),
		"width": templateCanvasWidth(req.Width), "height": templateCanvasHeight(req.Height),
		"bg_color": req.BgColor, "bg_image": req.BgImage, "thumb": strings.TrimSpace(req.Thumb),
		"fit_mode": templateFitMode(req.FitMode), "theme": templateTheme(req.Theme),
		"refresh_interval": req.RefreshInterval, "remark": req.Remark,
	}
	if req.Widgets != nil {
		cols["widgets_json"] = marshalTemplateWidgets(req.Widgets)
	}
	if err := s.templates.Update(ctx, id, cols); err != nil {
		return nil, errInternal("模板更新失败")
	}
	// thumb 全量替换语义：换下/清空的旧图尽力回收。
	if cur.Thumb != "" && cur.Thumb != strings.TrimSpace(req.Thumb) {
		filestore.RemoveWithPrefix(templateFilesDir, filestore.TemplateURLPrefix, cur.Thumb)
	}
	auditWrite(ctx, s.audit, ActTemplateUpdate, "更新模板 id=%d name=%s", id, req.Name)
	return s.Get(ctx, id)
}

// Delete 软删除模板。
func (s *TemplateService) Delete(ctx context.Context, id uint) error {
	row, err := s.templates.FindByID(ctx, id)
	if err != nil {
		return errInternal("模板查询失败")
	}
	if row == nil {
		return errTemplateNotFound()
	}
	deleted, err := s.templates.Delete(ctx, id)
	if err != nil {
		return errInternal("模板删除失败")
	}
	if !deleted {
		return errTemplateNotFound()
	}
	auditWrite(ctx, s.audit, ActTemplateDelete, "删除模板 id=%d name=%s", id, row.Name)
	return nil
}

// SaveFromScreen 从大屏另存为模板（DOC-04 §3.13 #62）：复制画布属性 + 全量组件快照。
func (s *TemplateService) SaveFromScreen(ctx context.Context, creatorID uint, screenID uint, req TemplateFromScreenReq) (*TemplateDetail, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return nil, validationError(FieldError{Field: "name", Message: "模板名称不能为空"})
	}
	if len(name) > 128 {
		return nil, validationError(FieldError{Field: "name", Message: "模板名称不能超过 128 个字符"})
	}
	screen, err := s.screens.FindByID(ctx, screenID)
	if err != nil {
		return nil, errInternal("大屏查询失败")
	}
	if screen == nil {
		return nil, errScreenNotFound()
	}
	rows, err := s.widgets.ListByScreen(ctx, screenID)
	if err != nil {
		return nil, errInternal("组件查询失败")
	}
	if err := checkWidgetsPerScreen(ctx, len(rows)); err != nil {
		return nil, err
	}
	if err := checkMinRefreshSec(ctx, screen.RefreshInterval); err != nil {
		return nil, err
	}
	if n, err := s.templates.CountByName(ctx, name, 0); err != nil {
		return nil, errInternal("模板名称查重失败")
	} else if n > 0 {
		return nil, validationError(FieldError{Field: "name", Message: "模板名称已存在"})
	}

	snapshot := make([]TemplateWidgetItem, 0, len(rows))
	for i := range rows {
		snapshot = append(snapshot, TemplateWidgetItem{
			Type: rows[i].Type, Name: rows[i].Name,
			X: rows[i].X, Y: rows[i].Y, W: rows[i].W, H: rows[i].H, Z: rows[i].Z,
			Locked: rows[i].Locked, Hidden: rows[i].Hidden,
			Option:     jsonOrDefault(rows[i].OptionJSON),
			DataConfig: jsonOrDefault(rows[i].DataConfigJSON),
		})
	}
	row := &entity.BiScreenTemplate{
		Name: name, Category: strings.TrimSpace(req.Category),
		Width: screen.Width, Height: screen.Height,
		BgColor: screen.BgColor, BgImage: screen.BgImage,
		FitMode: screen.FitMode, Theme: screen.Theme,
		RefreshInterval: screen.RefreshInterval, Remark: req.Remark,
		CreatorID:   creatorID,
		WidgetsJSON: marshalTemplateWidgets(snapshot),
	}
	if err := s.templates.Create(ctx, row); err != nil {
		return nil, errInternal("模板创建失败")
	}
	auditWrite(ctx, s.audit, ActTemplateSaveFrom, "另存为模板 id=%d name=%s", row.ID, row.Name)
	return toTemplateDetail(row), nil
}

// CreateScreen 用模板新建大屏（DOC-04 §3.13 #63）：新 code、owner=当前用户、status=draft。
// 数据集存在性不校验（同 §3.12 导入语义，缺失时前端渲染占位）。
func (s *TemplateService) CreateScreen(ctx context.Context, ownerID uint, templateID uint, req TemplateCreateScreenReq) (*ScreenDetail, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return nil, validationError(FieldError{Field: "name", Message: "大屏名称不能为空"})
	}
	tpl, err := s.templates.FindByID(ctx, templateID)
	if err != nil {
		return nil, errInternal("模板查询失败")
	}
	if tpl == nil {
		return nil, errTemplateNotFound()
	}
	items := unmarshalTemplateWidgets(tpl.WidgetsJSON)
	if err := checkWidgetsPerScreen(ctx, len(items)); err != nil {
		return nil, err
	}
	if err := checkMinRefreshSec(ctx, tpl.RefreshInterval); err != nil {
		return nil, err
	}
	if len(items) > MaxWidgetsPerRequest {
		return nil, validationError(FieldError{
			Field:   "widgets",
			Message: fmt.Sprintf("模板组件过多（%d），超过 %d 上限", len(items), MaxWidgetsPerRequest),
		})
	}

	code, err := s.freeTemplateCode(ctx)
	if err != nil {
		return nil, err
	}

	var created entity.BiScreen
	err = s.screens.Transaction(ctx, func(tx *gorm.DB) error {
		screensTx := s.screens.WithTx(tx)
		widgetsTx := s.widgets.WithTx(tx)
		row := entity.BiScreen{
			Name:            s.templateScreenName(ctx, screensTx, name),
			Code:            code,
			Category:        tpl.Category,
			Width:           tpl.Width,
			Height:          tpl.Height,
			BgColor:         tpl.BgColor,
			BgImage:         tpl.BgImage,
			FitMode:         tpl.FitMode,
			Theme:           tpl.Theme,
			RefreshInterval: tpl.RefreshInterval,
			Remark:          tpl.Remark,
			Status:          entity.ScreenDraft,
			OwnerID:         ownerID,
		}
		if err := screensTx.Create(ctx, &row); err != nil {
			return err
		}
		rows := make([]entity.BiScreenWidget, len(items))
		for i := range items {
			rows[i] = entity.BiScreenWidget{
				ScreenID:       row.ID,
				Type:           items[i].Type,
				Name:           items[i].Name,
				X:              items[i].X,
				Y:              items[i].Y,
				W:              items[i].W,
				H:              items[i].H,
				Z:              i + 1,
				Locked:         items[i].Locked,
				Hidden:         items[i].Hidden,
				OptionJSON:     jsonOrDefault(items[i].Option),
				DataConfigJSON: jsonOrDefault(items[i].DataConfig),
				SortHint:       items[i].Z,
			}
		}
		if err := widgetsTx.Replace(tx, row.ID, rows); err != nil {
			return err
		}
		created = row
		return nil
	})
	if err != nil {
		return nil, passThroughBizError(err, "用模板建屏失败")
	}
	auditWrite(ctx, s.audit, ActTemplateCreateScreen, "用模板建屏 templateId=%d screenId=%d name=%s", templateID, created.ID, created.Name)
	return s.screenDetail(ctx, created.ID)
}

// UploadThumb 上传模板缩略图（DOC-04 §3.13 #64）：魔数判定 → UUID 落盘 → 更新列 → 删旧图。
func (s *TemplateService) UploadThumb(ctx context.Context, id uint, content []byte) (string, error) {
	cur, err := s.templates.FindByID(ctx, id)
	if err != nil {
		return "", errInternal("模板查询失败")
	}
	if cur == nil {
		return "", errTemplateNotFound()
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
	url, err := filestore.SaveImageWithPrefix(templateFilesDir, filestore.TemplateURLPrefix, content, ext)
	if err != nil {
		return "", errInternal("缩略图保存失败")
	}
	if err := s.templates.Update(ctx, id, map[string]any{"thumb": url}); err != nil {
		filestore.RemoveWithPrefix(templateFilesDir, filestore.TemplateURLPrefix, url)
		return "", errInternal("模板更新失败")
	}
	if cur.Thumb != "" && cur.Thumb != url {
		filestore.RemoveWithPrefix(templateFilesDir, filestore.TemplateURLPrefix, cur.Thumb)
	}
	return url, nil
}

// validateTemplateReq 校验模板基本字段（画布约束复用大屏域常量）。
func (s *TemplateService) validateTemplateReq(ctx context.Context, req TemplateReq, excludeID uint) []FieldError {
	var fe []FieldError
	add := func(field, msg string) { fe = append(fe, FieldError{Field: field, Message: msg}) }

	name := strings.TrimSpace(req.Name)
	switch {
	case name == "":
		add("name", "模板名称不能为空")
	case len(name) > 128:
		add("name", "模板名称不能超过 128 个字符")
	}
	if len(req.Category) > 64 {
		add("category", "类别不能超过 64 个字符")
	}
	if len(req.BgColor) > 32 {
		add("bgColor", "背景色不能超过 32 个字符")
	}
	if len(req.BgImage) > 255 {
		add("bgImage", "背景图地址不能超过 255 个字符")
	}
	thumb := strings.TrimSpace(req.Thumb)
	switch {
	case thumb == "":
	case len(thumb) > 255:
		add("thumb", "缩略图地址不能超过 255 个字符")
	case !strings.HasPrefix(thumb, filestore.TemplateURLPrefix):
		add("thumb", "缩略图地址不合法")
	}
	if len(req.Remark) > 255 {
		add("remark", "备注不能超过 255 个字符")
	}
	if name != "" {
		if n, err := s.templates.CountByName(ctx, name, excludeID); err != nil {
			add("name", "名称查重失败")
		} else if n > 0 {
			add("name", "模板名称已存在")
		}
	}
	return fe
}

// validateTemplateWidgets 复用 WidgetItem 静态校验（类型/坐标/尺寸/体积上限）。
func validateTemplateWidgets(items []TemplateWidgetItem) []FieldError {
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

func marshalTemplateWidgets(items []TemplateWidgetItem) types.JSONRaw {
	if len(items) == 0 {
		return types.JSONRaw("[]")
	}
	buf, err := json.Marshal(items)
	if err != nil {
		return types.JSONRaw("[]")
	}
	return types.JSONRaw(buf)
}

func unmarshalTemplateWidgets(raw types.JSONRaw) []TemplateWidgetItem {
	if raw.IsEmpty() {
		return nil
	}
	var out []TemplateWidgetItem
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil
	}
	return out
}

func toTemplateItem(t *entity.BiScreenTemplate) TemplateItem {
	return TemplateItem{
		ID: t.ID, Name: t.Name, Category: t.Category,
		Width: t.Width, Height: t.Height,
		BgColor: t.BgColor, BgImage: t.BgImage, Thumb: t.Thumb,
		FitMode: t.FitMode, Theme: t.Theme, RefreshInterval: t.RefreshInterval,
		Remark: t.Remark, WidgetCount: len(unmarshalTemplateWidgets(t.WidgetsJSON)),
		CreatorID: t.CreatorID, CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
	}
}

func toTemplateDetail(t *entity.BiScreenTemplate) *TemplateDetail {
	items := unmarshalTemplateWidgets(t.WidgetsJSON)
	if items == nil {
		items = []TemplateWidgetItem{}
	}
	return &TemplateDetail{TemplateItem: toTemplateItem(t), Widgets: items}
}

func templateCanvasWidth(w int) int {
	if w == 0 {
		return defaultScreenWidth
	}
	return w
}

func templateCanvasHeight(h int) int {
	if h == 0 {
		return defaultScreenHeight
	}
	return h
}

func templateFitMode(m string) string {
	switch strings.ToLower(strings.TrimSpace(m)) {
	case "":
		return entity.FitScale
	case entity.FitScale, entity.FitWidth, entity.FitHeight, entity.FitStretch:
		return strings.ToLower(strings.TrimSpace(m))
	default:
		return entity.FitScale
	}
}

func templateTheme(t string) string {
	switch strings.ToLower(strings.TrimSpace(t)) {
	case "":
		return entity.ScreenThemeDark
	case entity.ScreenThemeDark, entity.ScreenThemeLight:
		return strings.ToLower(strings.TrimSpace(t))
	default:
		return entity.ScreenThemeDark
	}
}

// freeTemplateCode 生成投放编码（复用大屏 code 查重，保证全局唯一不冲突）。
func (s *TemplateService) freeTemplateCode(ctx context.Context) (string, error) {
	return (&ScreenService{screens: s.screens}).freeCode(ctx)
}

// templateScreenName 用模板建屏时的名称去重（同名追加「（导入）」语义太重，这里追加序号）。
func (s *TemplateService) templateScreenName(ctx context.Context, screens *repository.ScreenRepo, name string) string {
	conflict := func(candidate string) bool {
		n, err := screens.CountByName(ctx, candidate, 0)
		return err == nil && n > 0
	}
	if !conflict(name) {
		return name
	}
	for i := 2; i <= 100; i++ {
		candidate := fmt.Sprintf("%s%d", name, i)
		if !conflict(candidate) {
			return candidate
		}
	}
	return fmt.Sprintf("%s-%d", name, time.Now().UnixMilli())
}

// screenDetail 组装后台详情（用模板建屏成功后返回，供前端直接跳转设计器）。
func (s *TemplateService) screenDetail(ctx context.Context, id uint) (*ScreenDetail, error) {
	svc := &ScreenService{screens: s.screens, widgets: s.widgets}
	return svc.detail(ctx, id)
}
