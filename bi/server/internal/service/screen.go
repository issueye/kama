// Package service 承载业务规则与事务语义（DOC-02 §2.1）：不 import gin，对外只返回 *errcode.BizError。
// 本文件是大屏域：大屏 CRUD、复制、发布状态机与投放视图；组件全量保存在 widget.go。
package service

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"bi/internal/pkg/filestore"
	"bi/internal/pkg/pubtoken"
	"bi/internal/repository"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/idd"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
)

const (
	// MinCanvasEdge / MaxCanvasEdge 画布宽高合法区间（逻辑像素）。
	MinCanvasEdge = 320
	MaxCanvasEdge = 7680

	// MaxWidgetsPerRequest 单次全量保存的组件数上限（后端计划 B15 约定，严于 DOC-02 §10 的 500）。
	MaxWidgetsPerRequest = 128
	// MaxWidgetPayloadBytes 单个组件 option + dataConfig 序列化后的体积上限（DOC-04 §5.1）。
	MaxWidgetPayloadBytes = 256 * 1024

	MaxWidgetTypeLen = 32
	MaxWidgetNameLen = 64
	MinWidgetEdge    = 20

	defaultScreenWidth  = 1920
	defaultScreenHeight = 1080
)

// widgetField 定位组件级校验失败：widgets[下标].字段，前端据此高亮第几个组件。
func widgetField(index int, field string) string {
	return fmt.Sprintf("widgets[%d].%s", index, field)
}

// validationError 把若干字段错误包成 A0100。
// FieldError / ParamErr 是 RBAC 同事在 service/auth.go 里定的全包共用约定，
// 大屏域直接复用，免得两套 A0100 出参形状不一致（DOC-04 §1.2/§1.3）。
func validationError(fields ...FieldError) *errcode.BizError {
	if len(fields) == 0 {
		fields = []FieldError{{Field: "body", Message: "参数不合法"}}
	}
	return ParamErr(fields...)
}

func errScreenNotFound() *errcode.BizError { return errcode.New(bizcode.B0520) }

func errScreenNotPublished() *errcode.BizError {
	return errcode.New(bizcode.B0521, errcode.WithMsg("大屏未发布或已下线，暂不可访问"))
}

// errPublishTokenInvalid 投放令牌缺失或不匹配（DOC-04 §3.19）：出参不含任何大屏字段。
func errPublishTokenInvalid() *errcode.BizError { return errcode.New(bizcode.B0541) }

// errDatasetNotReferenced 匿名取数命中白名单外数据集（DOC-04 §3.19 #100）：该项降级为 error 占位。
func errDatasetNotReferenced() *errcode.BizError { return errcode.New(bizcode.B0542) }

func errInternal(msg string) *errcode.BizError { return errcode.With(errcode.B0100, msg, nil) }

// passThroughBizError 让事务回调里主动抛出的业务错误原样上抛（同时触发回滚），
// 其余错误（驱动/连接）统一收敛成 B0100，不外泄 SQL 细节。
func passThroughBizError(err error, fallback string) error {
	if err == nil {
		return nil
	}
	var be *errcode.BizError
	if errors.As(err, &be) {
		return be
	}
	return errInternal(fallback)
}

// isUniqueViolation 只按错误文本判断：GORM 的 ErrDuplicatedKey 需要打开 TranslateError，
// 且四种驱动的驱动原文各不相同，这里覆盖已知的四类措辞（sqlite/mysql/postgres/sqlserver）。
func isUniqueViolation(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unique") ||
		strings.Contains(msg, "duplicate key") ||
		strings.Contains(msg, "unique constraint")
}

// ScreenReq 是 POST/PUT /api/screens 的请求体（DOC-04 §3.7）。
// code 仅创建时可带；status 不经本接口修改，一律走 PUT /screens/{id}/status。
type ScreenReq struct {
	Name            string `json:"name"`
	Code            string `json:"code"`
	Category        string `json:"category"`
	Width           int    `json:"width"`
	Height          int    `json:"height"`
	BgColor         string `json:"bgColor"`
	BgImage         string `json:"bgImage"`
	Thumb           string `json:"thumb"`
	FitMode         string `json:"fitMode"`
	Theme           string `json:"theme"`
	RefreshInterval int    `json:"refreshInterval"`
	Remark          string `json:"remark"`
}

// ScreenItem 是列表项：不含 widgets，额外带 widgetCount（DOC-04 §3.7）。
type ScreenItem struct {
	ID              uint       `json:"id"`
	Name            string     `json:"name"`
	Code            string     `json:"code"`
	Category        string     `json:"category"`
	Width           int        `json:"width"`
	Height          int        `json:"height"`
	BgColor         string     `json:"bgColor"`
	BgImage         string     `json:"bgImage"`
	Thumb           string     `json:"thumb"`
	FitMode         string     `json:"fitMode"`
	Theme           string     `json:"theme"`
	RefreshInterval int        `json:"refreshInterval"`
	Status          string     `json:"status"`
	PublishAt       *time.Time `json:"publishAt"`
	// HasPublishToken 是否持有投放令牌（DOC-04 §3.7）：列表/详情不回明文令牌，
	// 明文仅在发布动作与重置响应中返回一次；本字段供前端判断链接可用性/撤销状态。
	HasPublishToken bool      `json:"hasPublishToken"`
	OwnerID         uint      `json:"ownerId"`
	OwnerName       string    `json:"ownerName"`
	Remark          string    `json:"remark"`
	WidgetCount     int64     `json:"widgetCount"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

// ScreenDetail 是后台详情：画布信息 + 按 z 升序的组件（DOC-04 §3.7）。
type ScreenDetail struct {
	ScreenItem
	Widgets []WidgetItem `json:"widgets"`
	// Warnings 仅复制/导入响应携带（P1-6）：含自定义脚本时提示审计；普通详情不返回。
	Warnings []string `json:"warnings,omitempty"`
}

// ScreenView 是投放视图出参：只保留渲染所需的画布与组件，
// 不含 status/publishAt/ownerId/remark/时间戳等后台字段。
type ScreenView struct {
	ID              uint         `json:"id"`
	Name            string       `json:"name"`
	Width           int          `json:"width"`
	Height          int          `json:"height"`
	BgColor         string       `json:"bgColor"`
	BgImage         string       `json:"bgImage"`
	FitMode         string       `json:"fitMode"`
	Theme           string       `json:"theme"`
	RefreshInterval int          `json:"refreshInterval"`
	Widgets         []WidgetItem `json:"widgets"`
}

// ScreenStatusResp 是发布/下线的出参（DOC-04 §3.7）。
type ScreenStatusResp struct {
	Status      string     `json:"status"`
	PublishAt   *time.Time `json:"publishAt"`
	PreviewPath string     `json:"previewPath"`
	// PublishToken 供前端拼投放链接（${origin}/screen/{code}/view?token=…）；空串表示尚未发布过。
	PublishToken string `json:"publishToken"`
	// Warnings 发布强警告（P1-4，D6=B）：该屏引用 script/http 数据集时逐条点名，
	// 前端须显著展示；无此类数据集时不返回。只在发布动作出现。
	Warnings []string `json:"warnings,omitempty"`
}

// OwnerNames 解析归属人显示名，由 RBAC 域的 *repository.UserRepo 实现。
// 只声明大屏需要的那一个方法：域之间靠接口耦合，不互相拖整个仓储。
type OwnerNames interface {
	ListNicknames(ctx context.Context, uids []uint) (map[uint]string, error)
}

// ScreenService 负责大屏本体的全部业务规则。
type ScreenService struct {
	screens *repository.ScreenRepo
	widgets *repository.WidgetRepo
	// datasets/dataSources 供发布警告核查引用数据集类型（P1-4）；可为 nil（警告降级为无法核查提示）。
	datasets    *repository.DatasetRepo
	dataSources *repository.DataSourceRepo
	// owners 可为 nil：此时 ownerName 留空。大屏域的单测因此不必装配用户域。
	owners OwnerNames
	// audit 可为 nil：投放令牌重置/撤销的审计记录器（框架 audit 仓储）。
	audit AuditLogger
}

// NewScreenService 由 di 装配。datasets/dataSources 供发布时核查 script/http
// 引用并生成强警告（P1-4），可为 nil（此时警告降级为「无法核查」提示，不阻断发布）。
func NewScreenService(screens *repository.ScreenRepo, widgets *repository.WidgetRepo,
	datasets *repository.DatasetRepo, dataSources *repository.DataSourceRepo,
	owners OwnerNames, audit AuditLogger) *ScreenService {
	return &ScreenService{
		screens: screens, widgets: widgets,
		datasets: datasets, dataSources: dataSources,
		owners: owners, audit: audit,
	}
}

// Create 新建大屏，初始状态恒为 draft。
// code 缺省时用 idd 生成短标识；显式传入但已被占用 → A0100 且指明 code 字段。
func (s *ScreenService) Create(ctx context.Context, ownerID uint, req ScreenReq) (*ScreenDetail, error) {
	if strings.TrimSpace(req.Code) == "" {
		code, err := s.freeCode(ctx)
		if err != nil {
			return nil, err
		}
		req.Code = code
	}
	fields, normalized := s.validateScreenReq(ctx, req, 0)
	if len(fields) > 0 {
		return nil, validationError(fields...)
	}
	if err := checkMinRefreshSec(ctx, normalized.RefreshInterval); err != nil {
		return nil, err
	}

	row := &entity.BiScreen{
		Name: normalized.Name, Code: normalized.Code, Category: normalized.Category,
		Width: normalized.Width, Height: normalized.Height,
		BgColor: normalized.BgColor, BgImage: normalized.BgImage,
		Thumb:   normalized.Thumb,
		FitMode: normalized.FitMode, Theme: normalized.Theme,
		RefreshInterval: normalized.RefreshInterval,
		Remark:          normalized.Remark,
		OwnerID:         ownerID,
		// 带 default 标签的列必须显式赋值：Go 侧零值时 GORM 不落列，
		// 只能拿到数据库默认值，无法表达"就是要 draft"。宽高同样由 validate 兜成确定值。
		Status: entity.ScreenDraft,
	}
	if err := s.screens.Create(ctx, row); err != nil {
		if isUniqueViolation(err) {
			return nil, validationError(FieldError{Field: "code", Message: "大屏编码已被占用"})
		}
		return nil, errInternal("大屏创建失败")
	}
	auditWrite(ctx, s.audit, ActScreenCreate, "创建大屏 id=%d name=%s code=%s", row.ID, row.Name, row.Code)
	return s.detail(ctx, row.ID)
}

// Update 修改画布与基本信息。code 与 status 都不经此接口变更（DOC-04 §3.7）。
func (s *ScreenService) Update(ctx context.Context, id uint, req ScreenReq) (*ScreenDetail, error) {
	cur, err := s.requireScreen(ctx, id)
	if err != nil {
		return nil, err
	}
	// 忽略入参 code：唯一编码一旦创建就固定，投放链接依赖它（DOC-02 §3.3）。
	req.Code = cur.Code

	fields, normalized := s.validateScreenReq(ctx, req, id)
	if len(fields) > 0 {
		return nil, validationError(fields...)
	}
	if err := checkMinRefreshSec(ctx, normalized.RefreshInterval); err != nil {
		return nil, err
	}

	cols := map[string]any{
		"name": normalized.Name, "category": normalized.Category,
		"width": normalized.Width, "height": normalized.Height,
		"bg_color": normalized.BgColor, "bg_image": normalized.BgImage,
		"thumb":    normalized.Thumb,
		"fit_mode": normalized.FitMode, "theme": normalized.Theme,
		"refresh_interval": normalized.RefreshInterval, "remark": normalized.Remark,
	}
	if err := s.screens.Update(ctx, id, cols); err != nil {
		return nil, errInternal("大屏更新失败")
	}
	// thumb 为全量替换语义：被换下/清空的旧图文件尽力回收，失败不影响响应。
	if cur.Thumb != "" && cur.Thumb != normalized.Thumb {
		filestore.Remove(screenFilesDir, cur.Thumb)
	}
	auditWrite(ctx, s.audit, ActScreenUpdate, "更新大屏 id=%d name=%s", id, normalized.Name)
	return s.detail(ctx, id)
}

// screenFilesDir 简介图落盘目录：生产恒为 filestore.ScreenDir，测试注入临时目录。
var screenFilesDir = filestore.ScreenDir

// UploadThumb 上传并落盘大屏简介图（DOC-04 §3.7 #53）。
// 魔数判定图片类型 → UUID 重命名落盘 → 更新 thumb 列 → 尽力删除旧图；
// 落库失败时回收刚写入的文件，避免留下无引用孤儿。
func (s *ScreenService) UploadThumb(ctx context.Context, id uint, content []byte) (string, error) {
	cur, err := s.requireScreen(ctx, id)
	if err != nil {
		return "", err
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
	url, err := filestore.SaveImage(screenFilesDir, content, ext)
	if err != nil {
		return "", errInternal("简介图保存失败")
	}
	if err := s.screens.Update(ctx, id, map[string]any{"thumb": url}); err != nil {
		filestore.Remove(screenFilesDir, url)
		return "", errInternal("大屏更新失败")
	}
	if cur.Thumb != "" && cur.Thumb != url {
		filestore.Remove(screenFilesDir, cur.Thumb)
	}
	return url, nil
}

// Get 后台详情（含组件，z 升序）。不存在返回 B0520。
func (s *ScreenService) Get(ctx context.Context, id uint) (*ScreenDetail, error) {
	if _, err := s.requireScreen(ctx, id); err != nil {
		return nil, err
	}
	return s.detail(ctx, id)
}

// ScreenQuery 是列表筛选入参。handler 只认 service 的结构，不必 import repository。
type ScreenQuery struct {
	Keyword  string `form:"keyword"`
	Category string `form:"category"`
	Status   string `form:"status"`
}

// List 分页列表，带 widgetCount（一次 GROUP BY，不逐行查，DOC-02 §10）。
func (s *ScreenService) List(ctx context.Context, p pagex.Page, q ScreenQuery) (*pagex.PageResult[ScreenItem], error) {
	p.Normalize()
	f := repository.ScreenFilter{Keyword: q.Keyword, Category: q.Category, Status: q.Status}
	rows, total, err := s.screens.List(ctx, p, f)
	if err != nil {
		return nil, errInternal("大屏列表查询失败")
	}
	ids := make([]uint, 0, len(rows))
	for i := range rows {
		ids = append(ids, rows[i].ID)
	}
	counts, err := s.widgets.CountByScreens(ctx, ids)
	if err != nil {
		return nil, errInternal("组件数量统计失败")
	}
	list := make([]ScreenItem, 0, len(rows))
	for i := range rows {
		// 列表项不回明文令牌（toScreenItem 只带 hasPublishToken 布尔）。
		list = append(list, toScreenItem(&rows[i], counts[rows[i].ID]))
	}
	names := s.resolveOwners(ctx, ownerIDsOfItems(list))
	for i := range list {
		list[i].OwnerName = names[list[i].OwnerID]
	}
	out := pagex.NewPageResult(list, total, p)
	// 超出授权数量的部分不对外展示
	quota.ClipPage(ctx, quotaKeyScreen, &out, p)
	return &out, nil
}

// Categories 类别下拉（供列表筛选参数使用）。
func (s *ScreenService) Categories(ctx context.Context) ([]string, error) {
	out, err := s.screens.CategoryOptions(ctx)
	if err != nil {
		return nil, errInternal("大屏类别查询失败")
	}
	return out, nil
}

// Delete 级联物理删除该屏全部组件，大屏本身软删，两步在一个事务内：
// 只删组件没删掉大屏（或反之）都会留下无法渲染的孤儿屏。
func (s *ScreenService) Delete(ctx context.Context, id uint) error {
	if _, err := s.requireScreen(ctx, id); err != nil {
		return err
	}
	err := s.screens.Transaction(ctx, func(tx *gorm.DB) error {
		if err := s.widgets.Replace(tx, id, nil); err != nil {
			return err
		}
		deleted, err := s.screens.WithTx(tx).Delete(ctx, id)
		if err != nil {
			return err
		}
		if !deleted {
			return errScreenNotFound()
		}
		return nil
	})
	if err == nil {
		auditWrite(ctx, s.audit, ActScreenDelete, "删除大屏 id=%d", id)
	}
	return passThroughBizError(err, "大屏删除失败")
}

// Copy 复制大屏（DOC-04 §3.1 #46）：新 code、名称加"副本"后缀、组件整体复制一份。
// 副本一律回到 draft 且不继承 publishAt/投放令牌，避免复制出一个直接对外可访问的投放页。
func (s *ScreenService) Copy(ctx context.Context, id uint, ownerID uint, operator, ip string) (*ScreenDetail, error) {
	src, err := s.requireScreen(ctx, id)
	if err != nil {
		return nil, err
	}
	srcWidgets, err := s.widgets.ListByScreen(ctx, id)
	if err != nil {
		return nil, errInternal("组件查询失败")
	}
	// 副本继承组件数与刷新间隔，同样受 widgetsPerScreen/minRefreshSec 约束
	// （降级后源屏超限时复制被拒，先删减组件或调大间隔再复制）。
	if err := checkWidgetsPerScreen(ctx, len(srcWidgets)); err != nil {
		return nil, err
	}
	if err := checkMinRefreshSec(ctx, src.RefreshInterval); err != nil {
		return nil, err
	}

	code, err := s.freeCode(ctx)
	if err != nil {
		return nil, err
	}

	var created entity.BiScreen
	err = s.screens.Transaction(ctx, func(tx *gorm.DB) error {
		row := *src
		row.Base = entity.Base{}
		row.Name = s.freeCopyName(ctx, s.screens.WithTx(tx), src.Name)
		row.Code = code
		row.Status = entity.ScreenDraft
		row.PublishAt = nil
		row.PublishToken = "" // 副本不继承投放令牌，发布时铸新令牌
		row.OwnerID = ownerID
		if err := s.screens.WithTx(tx).Create(ctx, &row); err != nil {
			return err
		}
		copies := make([]entity.BiScreenWidget, 0, len(srcWidgets))
		for i := range srcWidgets {
			w := srcWidgets[i]
			w.Base = entity.Base{}
			w.ScreenID = row.ID
			copies = append(copies, w)
		}
		if err := s.widgets.Replace(tx, row.ID, copies); err != nil {
			return err
		}
		created = row
		return nil
	})
	if err != nil {
		return nil, passThroughBizError(err, "大屏复制失败")
	}
	detail, err := s.detail(ctx, created.ID)
	if err != nil {
		return nil, err
	}
	auditLog(ctx, s.audit, operator, ActScreenCopy, fmt.Sprintf("复制大屏 源id=%d 副本id=%d name=%s", id, created.ID, created.Name), ip)
	// P1-6：副本含自定义脚本时提示审计并落审计事件（只记处数，不记原文）。
	options := make([]json.RawMessage, 0, len(srcWidgets))
	for i := range srcWidgets {
		options = append(options, json.RawMessage(srcWidgets[i].OptionJSON))
	}
	if n := countCustomScripts(options); n > 0 {
		detail.Warnings = scriptWarnings(n)
		auditLog(ctx, s.audit, operator, ActScreenCopyWithScript,
			fmt.Sprintf("复制含自定义脚本的大屏（源 id=%d，副本 id=%d，名称 %q，脚本 %d 处）", src.ID, created.ID, created.Name, n), ip)
	}
	return detail, nil
}

// ScreenExportVersion 导出载荷版本（DOC-04 §3.11）：导入侧按白名单校验。
const ScreenExportVersion = "1"

// ScreenExportMeta 导出载荷的屏元数据（DOC-04 §3.11）：不含 thumb/code/status/owner。
type ScreenExportMeta struct {
	Name            string `json:"name"`
	Category        string `json:"category"`
	Width           int    `json:"width"`
	Height          int    `json:"height"`
	BgColor         string `json:"bgColor"`
	BgImage         string `json:"bgImage"`
	FitMode         string `json:"fitMode"`
	Theme           string `json:"theme"`
	RefreshInterval int    `json:"refreshInterval"`
	Remark          string `json:"remark"`
}

// ScreenExportFile 大屏导出/导入载荷（DOC-04 §3.11/#55 与 §3.12/#56）。
type ScreenExportFile struct {
	Version    string           `json:"version"`
	ExportedAt time.Time        `json:"exportedAt"`
	Screen     ScreenExportMeta `json:"screen"`
	Widgets    []WidgetItem     `json:"widgets"`
}

// Export 导出大屏（§3.11 #55）：元数据 + 全量组件（z 升序），供前端生成 JSON 文件。
func (s *ScreenService) Export(ctx context.Context, id uint) (*ScreenExportFile, error) {
	if err := requireFeature(ctx, featureScreenExport, "大屏导出"); err != nil {
		return nil, err
	}
	row, err := s.requireScreen(ctx, id)
	if err != nil {
		return nil, err
	}
	rows, err := s.widgets.ListByScreen(ctx, id)
	if err != nil {
		return nil, errInternal("组件查询失败")
	}
	auditWrite(ctx, s.audit, ActScreenExport, "导出大屏 id=%d name=%s", id, row.Name)
	return &ScreenExportFile{
		Version:    ScreenExportVersion,
		ExportedAt: time.Now().UTC(),
		Screen: ScreenExportMeta{
			Name:            row.Name,
			Category:        row.Category,
			Width:           row.Width,
			Height:          row.Height,
			BgColor:         row.BgColor,
			BgImage:         row.BgImage,
			FitMode:         row.FitMode,
			Theme:           row.Theme,
			RefreshInterval: row.RefreshInterval,
			Remark:          row.Remark,
		},
		Widgets: toWidgetItems(rows),
	}, nil
}

// Import 导入大屏（§3.12 #56）：新 code、owner=当前用户、status=draft；
// 来源组件 id/tempId 一律忽略重建，z 按数组下标重排，option（含编组 groupId）与 dataConfig 原样透传；
// 数据集存在性不做校验（跨环境数据集需单独迁移，缺失时前端渲染占位而非阻断导入，§3.12 约定）。
func (s *ScreenService) Import(ctx context.Context, ownerID uint, payload *ScreenExportFile, operator, ip string) (*ScreenDetail, error) {
	if err := requireFeature(ctx, featureScreenImport, "大屏导入"); err != nil {
		return nil, err
	}
	if payload == nil {
		return nil, validationError(FieldError{Field: "body", Message: "请提供导出文件内容"})
	}
	if payload.Version != ScreenExportVersion {
		return nil, validationError(FieldError{
			Field:   "version",
			Message: fmt.Sprintf("不支持的文件版本 %q，当前支持 %q", payload.Version, ScreenExportVersion),
		})
	}

	meta := payload.Screen
	meta.Name = strings.TrimSpace(meta.Name)
	if meta.Name == "" {
		return nil, validationError(FieldError{Field: "screen.name", Message: "大屏名称不能为空"})
	}
	w, h := meta.Width, meta.Height
	if w == 0 {
		w = defaultScreenWidth
	}
	if h == 0 {
		h = defaultScreenHeight
	}
	if w < MinCanvasEdge || w > MaxCanvasEdge || h < MinCanvasEdge || h > MaxCanvasEdge {
		return nil, validationError(FieldError{
			Field:   "screen",
			Message: fmt.Sprintf("画布尺寸必须在 %d~%d（逻辑像素）之间", MinCanvasEdge, MaxCanvasEdge),
		})
	}

	items := payload.Widgets
	if len(items) > MaxWidgetsPerRequest {
		return nil, validationError(FieldError{
			Field:   "widgets",
			Message: fmt.Sprintf("单次最多导入 %d 个组件，当前 %d 个", MaxWidgetsPerRequest, len(items)),
		})
	}
	if err := checkWidgetsPerScreen(ctx, len(items)); err != nil {
		return nil, err
	}
	if err := checkMinRefreshSec(ctx, meta.RefreshInterval); err != nil {
		return nil, err
	}
	for i := range items {
		if err := checkWidgetRefreshInterval(ctx, items[i].DataConfig); err != nil {
			return nil, err
		}
	}
	var fe []FieldError
	for i := range items {
		item := items[i]
		item.Type = strings.TrimSpace(item.Type)
		item.Name = strings.TrimSpace(item.Name)
		// 来源环境的主键/临时 id 一律忽略，导入时重建
		item.ID = 0
		item.TempID = ""
		item.ScreenID = 0
		fe = append(fe, validateWidgetFields(i, item)...)
		items[i] = item
	}
	if len(fe) > 0 {
		return nil, validationError(fe...)
	}

	code, err := s.freeCode(ctx)
	if err != nil {
		return nil, err
	}

	var created entity.BiScreen
	err = s.screens.Transaction(ctx, func(tx *gorm.DB) error {
		row := entity.BiScreen{
			Name:            s.importScreenName(ctx, s.screens.WithTx(tx), meta.Name),
			Code:            code,
			Category:        meta.Category,
			Width:           w,
			Height:          h,
			BgColor:         meta.BgColor,
			BgImage:         meta.BgImage,
			FitMode:         meta.FitMode,
			Theme:           meta.Theme,
			RefreshInterval: meta.RefreshInterval,
			Remark:          meta.Remark,
			Status:          entity.ScreenDraft,
			OwnerID:         ownerID,
		}
		if err := s.screens.WithTx(tx).Create(ctx, &row); err != nil {
			return err
		}

		rows := make([]entity.BiScreenWidget, len(items))
		for i := range items {
			item := items[i]
			rows[i] = entity.BiScreenWidget{
				ScreenID:       row.ID,
				Type:           item.Type,
				Name:           item.Name,
				X:              item.X,
				Y:              item.Y,
				W:              item.W,
				H:              item.H,
				Z:              i + 1, // z 按数组下标归一化（同 §3.8）
				Locked:         item.Locked,
				Hidden:         item.Hidden,
				OptionJSON:     jsonOrDefault(item.Option),
				DataConfigJSON: jsonOrDefault(item.DataConfig),
				SortHint:       item.Z, // 保留来源 z 便于排查层序漂移
			}
		}
		if err := s.widgets.Replace(tx, row.ID, rows); err != nil {
			return err
		}
		created = row
		return nil
	})
	if err != nil {
		return nil, passThroughBizError(err, "大屏导入失败")
	}
	detail, err := s.detail(ctx, created.ID)
	if err != nil {
		return nil, err
	}
	auditLog(ctx, s.audit, operator, ActScreenImport, fmt.Sprintf("导入大屏 id=%d name=%s", created.ID, created.Name), ip)
	// P1-6：导入含自定义脚本时提示审计并落审计事件（只记处数，不记原文）。
	options := make([]json.RawMessage, 0, len(items))
	for i := range items {
		options = append(options, json.RawMessage(items[i].Option))
	}
	if n := countCustomScripts(options); n > 0 {
		detail.Warnings = scriptWarnings(n)
		auditLog(ctx, s.audit, operator, ActScreenImportWithScript,
			fmt.Sprintf("导入含自定义脚本的大屏（id=%d，名称 %q，脚本 %d 处）", created.ID, created.Name, n), ip)
	}
	return detail, nil
}

// importScreenName 导入名称去重：与现有大屏同名时依次尝试「（导入）」「（导入2）」「（导入3）」…。
func (s *ScreenService) importScreenName(ctx context.Context, repo *repository.ScreenRepo, name string) string {
	conflict := func(candidate string) bool {
		n, err := repo.CountByName(ctx, candidate, 0)
		return err == nil && n > 0
	}
	if !conflict(name) {
		return name
	}
	if !conflict(name + "（导入）") {
		return name + "（导入）"
	}
	for i := 2; ; i++ {
		candidate := fmt.Sprintf("%s（导入%d）", name, i)
		if !conflict(candidate) {
			return candidate
		}
		if i > 1000 {
			return fmt.Sprintf("%s（导入%d）", name, time.Now().UnixMilli())
		}
	}
}

// Publish 发布大屏并记录发布时间。
//
// 空组件也允许发布：DOC-04 §3.7 对 PUT /screens/{id}/status 只约定取值与出参，
// 未对组件数量设门槛；§8 联调清单里与发布相关的唯一断言是"发布后 viewer 访问 /view 成功、
// 置 offline 后返回 B0521"。因此这里不加"组件数 ≥ 1"的限制——空屏投放出去是一张白底画布，
// 属于用户可预期的结果，而不是需要后端拦截的错误。
func (s *ScreenService) Publish(ctx context.Context, id uint) (*ScreenStatusResp, error) {
	return s.changeStatus(ctx, id, entity.ScreenPublished)
}

// Offline 下线大屏：投放页立即不可访问（/view 返回 B0521，DOC-04 §1.3 投放页专用）。
// publishAt 保留，作为"最后一次发布时间"的审计信息。
func (s *ScreenService) Offline(ctx context.Context, id uint) (*ScreenStatusResp, error) {
	return s.changeStatus(ctx, id, entity.ScreenOffline)
}

// ChangeStatus 承接 PUT /screens/{id}/status（DOC-04 §3.1 #47：发布/下线/回草稿）。
// 状态机主线是 draft → published → offline → published；#47 明确允许回草稿，
// 因此这里只校验取值白名单、不锁死迁移矩阵，published↔draft 等等价路径都放行。
func (s *ScreenService) ChangeStatus(ctx context.Context, id uint, status string) (*ScreenStatusResp, error) {
	switch status {
	case entity.ScreenPublished, entity.ScreenOffline, entity.ScreenDraft:
		return s.changeStatus(ctx, id, status)
	default:
		return nil, validationError(FieldError{Field: "status", Message: "status 只能是 draft、published 或 offline"})
	}
}

func (s *ScreenService) changeStatus(ctx context.Context, id uint, status string) (*ScreenStatusResp, error) {
	cur, err := s.requireScreen(ctx, id)
	if err != nil {
		return nil, err
	}

	var publishAt *time.Time
	if status == entity.ScreenPublished && cur.Status != entity.ScreenPublished {
		// 仅状态真正迁入 published 时刷新发布时间；对已发布大屏重复提交是
		// 幂等取令牌动作（前端拼投放链接），不改 publishAt。
		at := time.Now().UTC()
		publishAt = &at
	}
	// 投放令牌（DOC-04 §3.7）：状态为 published 且当前无令牌时铸造一枚；
	// 令牌非空时一律不动，因此「重复提交 published」是幂等操作（已分发的投放链接长期可用），
	// 同理升级前就已发布、令牌为空的存量大屏也能靠重新提交一次 published 补发令牌。
	var token *string
	if status == entity.ScreenPublished && cur.PublishToken == "" {
		generated, gErr := pubtoken.New()
		if gErr != nil {
			return nil, errInternal("投放令牌生成失败")
		}
		token = &generated
	}
	// 用 Update 指定列，不用整行 Save：status 带 default:draft，Save 会把其他零值列一起写坏。
	if err := s.screens.UpdateStatus(ctx, id, status, publishAt, token); err != nil {
		return nil, errInternal("大屏状态更新失败")
	}
	if publishAt != nil {
		cur.PublishAt = publishAt
	}
	if token != nil {
		cur.PublishToken = *token
	}
	cur.Status = status
	// 明文令牌仅在发布动作响应返回一次：下线/回草稿响应不回令牌，
	// 避免借状态变更接口绕过「列表/详情不回明文」的可见范围。
	switch status {
	case entity.ScreenPublished:
		auditWrite(ctx, s.audit, ActScreenPublish, "发布大屏 id=%d name=%s", id, cur.Name)
	case entity.ScreenOffline:
		auditWrite(ctx, s.audit, ActScreenOffline, "下线大屏 id=%d name=%s", id, cur.Name)
	default:
		auditWrite(ctx, s.audit, ActScreenDraft, "大屏回草稿 id=%d name=%s", id, cur.Name)
	}
	respToken := ""
	var warnings []string
	if status == entity.ScreenPublished {
		respToken = cur.PublishToken
		warnings = s.publishWarnings(ctx, id)
	}
	return &ScreenStatusResp{
		Status:       status,
		PublishAt:    cur.PublishAt,
		PreviewPath:  previewPath(cur.Code),
		PublishToken: respToken,
		Warnings:     warnings,
	}, nil
}

// publishWarnings 生成发布强警告（P1-4，决策 D6=B）：该屏引用的数据集中，
// 凡所属数据源为 script/http 的逐条点名并说明投放收紧口径。核查失败不阻断
// 发布，但返回「无法核查」警告（失败可见，不静默放行）。
func (s *ScreenService) publishWarnings(ctx context.Context, screenID uint) []string {
	if s.datasets == nil || s.dataSources == nil {
		return []string{"无法核查该屏是否引用 script/http 数据集：投放上下文将对脚本与 HTTP 目标做收紧（db.query 限引用数据源、http 禁非公网地址），请人工确认。"}
	}
	refs, err := s.ReferencedDatasetIDs(ctx, screenID)
	if err != nil || len(refs) == 0 {
		if err != nil {
			return []string{"无法核查该屏引用的数据集：投放上下文将对脚本与 HTTP 目标做收紧，请人工确认。"}
		}
		return nil
	}
	ids := make([]uint, 0, len(refs))
	for id := range refs {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
	var warnings []string
	for _, datasetID := range ids {
		d, err := s.datasets.Get(ctx, datasetID)
		if err != nil || d == nil {
			continue // 引用已失效的数据集取数时自会报错，不在此重复警告
		}
		ds, err := s.dataSources.Get(ctx, d.DataSourceID)
		if err != nil || ds == nil {
			continue
		}
		switch ds.Type {
		case entity.DSScript:
			warnings = append(warnings, fmt.Sprintf(
				"该屏引用脚本数据集「%s」：免登录投放时 db.query 只能访问该屏引用数据集所属数据源、http 只能访问公网地址，未引用目标将被拒绝。", d.Name))
		case entity.DSHTTP:
			warnings = append(warnings, fmt.Sprintf(
				"该屏引用 HTTP 数据集「%s」：免登录投放时目标限于声明 URL 且禁止私网/回环地址，响应体上限 5 MiB、超时 10s。", d.Name))
		}
	}
	return warnings
}

// ResetPublishToken 重置投放令牌（DOC-04 §3.7 #108，决策 D4）：铸新令牌覆盖旧令牌，
// 旧链接立即失效；任意状态可重置（草稿/下线重置后重新发布即用新令牌）。
// 新令牌明文仅在本响应返回一次；审计详情只记大屏标识，不记令牌。
func (s *ScreenService) ResetPublishToken(ctx context.Context, id uint, operator, ip string) (*ScreenStatusResp, error) {
	cur, err := s.requireScreen(ctx, id)
	if err != nil {
		return nil, err
	}
	generated, gErr := pubtoken.New()
	if gErr != nil {
		return nil, errInternal("投放令牌生成失败")
	}
	if err := s.screens.Update(ctx, id, map[string]any{"publish_token": generated}); err != nil {
		return nil, errInternal("投放令牌重置失败")
	}
	auditLog(ctx, s.audit, operator, ActScreenPublishTokenReset,
		fmt.Sprintf("重置大屏投放令牌（id=%d，名称 %q，code=%s，状态 %s）", cur.ID, cur.Name, cur.Code, cur.Status), ip)
	return &ScreenStatusResp{
		Status: cur.Status, PublishAt: cur.PublishAt,
		PreviewPath: previewPath(cur.Code), PublishToken: generated,
	}, nil
}

// RevokePublishToken 撤销投放令牌（DOC-04 §3.7 #109，决策 D4）：清空令牌，
// 旧链接立即 403；撤销不可恢复，须重置令牌（或下线后重新发布铸新令牌）。
func (s *ScreenService) RevokePublishToken(ctx context.Context, id uint, operator, ip string) (*ScreenStatusResp, error) {
	cur, err := s.requireScreen(ctx, id)
	if err != nil {
		return nil, err
	}
	if err := s.screens.Update(ctx, id, map[string]any{"publish_token": ""}); err != nil {
		return nil, errInternal("投放令牌撤销失败")
	}
	auditLog(ctx, s.audit, operator, ActScreenPublishTokenRevoke,
		fmt.Sprintf("撤销大屏投放令牌（id=%d，名称 %q，code=%s，状态 %s）", cur.ID, cur.Name, cur.Code, cur.Status), ip)
	return &ScreenStatusResp{
		Status: cur.Status, PublishAt: cur.PublishAt,
		PreviewPath: previewPath(cur.Code), PublishToken: "",
	}, nil
}

// View 投放视图：只有 published 可访问，其余状态一律 B0521。
// codeOrID 同时接受数字 id 与投放 code（DOC-04 §3.1 #52 用 {id}，前端也常用 code 直链）。
func (s *ScreenService) View(ctx context.Context, codeOrID string) (*ScreenView, error) {
	row, err := s.publishScreen(ctx, codeOrID)
	if err != nil {
		return nil, err
	}
	return s.viewOf(ctx, row)
}

// PublishView 免登录投放视图（DOC-04 §3.19 #99）：出参与 View 逐字段一致，
// 差别只在多一步投放令牌自证。
func (s *ScreenService) PublishView(ctx context.Context, codeOrID, token string) (*ScreenView, error) {
	row, err := s.PublishScreen(ctx, codeOrID, token)
	if err != nil {
		return nil, err
	}
	return s.viewOf(ctx, row)
}

// PublishScreen 是投放通道三个端点的统一准入校验，顺序固定（DOC-04 §3.19）：
// 解析大屏失败 → B0520；状态非 published → B0521；令牌缺失或不匹配 → B0541（且不返回任何大屏字段）。
// 返回的实体只在本包内流转（供取数白名单与公告筛选定位大屏）。
func (s *ScreenService) PublishScreen(ctx context.Context, codeOrID, token string) (*entity.BiScreen, error) {
	row, err := s.publishScreen(ctx, codeOrID)
	if err != nil {
		return nil, err
	}
	// 令牌为空（含已撤销/历史 published 行尚未持有令牌）时任何请求都不通过，绝不放过空口令。
	// 比较走常量时间，避免逐字节短路泄漏令牌前缀（长度不同直接不等，长度本身非秘密）。
	provided := strings.TrimSpace(token)
	if row.PublishToken == "" ||
		subtle.ConstantTimeCompare([]byte(provided), []byte(row.PublishToken)) != 1 {
		return nil, errPublishTokenInvalid()
	}
	return row, nil
}

// ReferencedDatasetIDs 现场推导该大屏实际引用的数据集集合（DOC-04 §3.19 #100 的取数白名单）：
// 全部组件中 dataConfig.kind=dataset 且带 datasetId 的取值并集，含 hidden=true 与 type=dataset 的非可视组件。
// 白名单只由服务端按库中组件推导，绝不接受前端传入的集合。
func (s *ScreenService) ReferencedDatasetIDs(ctx context.Context, screenID uint) (map[uint]struct{}, error) {
	widgets, err := s.widgets.ListByScreen(ctx, screenID)
	if err != nil {
		return nil, errInternal("组件查询失败")
	}
	allowed := make(map[uint]struct{}, len(widgets))
	for i := range widgets {
		if kind, dsID := parseDataConfig(widgets[i].DataConfigJSON); kind == dataConfigKindDataset && dsID > 0 {
			allowed[dsID] = struct{}{}
		}
	}
	return allowed, nil
}

// PublishedDatasetIDs 汇总**全部已发布大屏**引用的数据集并集。
// 用途：只有 bi:screen:view（典型为只读访客 viewer）的账号打开投放页取数时，
// 服务端不放开全量查询，而是把范围收敛到「已发布大屏真正展示过的数据集」（DOC-04 §3.1 #40）。
func (s *ScreenService) PublishedDatasetIDs(ctx context.Context) (map[uint]struct{}, error) {
	ids, err := s.screens.ListIDsByStatus(ctx, entity.ScreenPublished)
	if err != nil {
		return nil, errInternal("已发布大屏查询失败")
	}
	allowed := make(map[uint]struct{})
	for _, id := range ids {
		set, err := s.ReferencedDatasetIDs(ctx, id)
		if err != nil {
			return nil, err
		}
		for dsID := range set {
			allowed[dsID] = struct{}{}
		}
	}
	return allowed, nil
}

// publishScreen 解析大屏并做投放状态校验：非 published（未发布/已下线/回草稿）一律 B0521。
func (s *ScreenService) publishScreen(ctx context.Context, codeOrID string) (*entity.BiScreen, error) {
	row, err := s.resolveScreen(ctx, codeOrID)
	if err != nil {
		return nil, err
	}
	if row.Status != entity.ScreenPublished {
		return nil, errScreenNotPublished()
	}
	return row, nil
}

// viewOf 组装投放视图出参（只有画布与组件，不含后台字段）。
func (s *ScreenService) viewOf(ctx context.Context, row *entity.BiScreen) (*ScreenView, error) {
	widgets, err := s.widgets.ListByScreen(ctx, row.ID)
	if err != nil {
		return nil, errInternal("组件查询失败")
	}
	return &ScreenView{
		ID: row.ID, Name: row.Name, Width: row.Width, Height: row.Height,
		BgColor: row.BgColor, BgImage: row.BgImage,
		FitMode: row.FitMode, Theme: row.Theme,
		RefreshInterval: row.RefreshInterval,
		Widgets:         toWidgetItems(widgets),
	}, nil
}

// resolveScreen 按 id 或 code 取屏；两者都可能命中（code 允许是纯数字），先 id 后 code。
func (s *ScreenService) resolveScreen(ctx context.Context, codeOrID string) (*entity.BiScreen, error) {
	key := strings.TrimSpace(codeOrID)
	if key == "" {
		return nil, errScreenNotFound()
	}
	if n, err := strconv.ParseUint(key, 10, 64); err == nil && n > 0 {
		row, dbErr := s.screens.FindByID(ctx, uint(n))
		if dbErr != nil {
			return nil, errInternal("大屏查询失败")
		}
		if row != nil {
			return row, nil
		}
	}
	row, dbErr := s.screens.FindByCode(ctx, key)
	if dbErr != nil {
		return nil, errInternal("大屏查询失败")
	}
	if row == nil {
		return nil, errScreenNotFound()
	}
	return row, nil
}

func (s *ScreenService) requireScreen(ctx context.Context, id uint) (*entity.BiScreen, error) {
	row, err := s.screens.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("大屏查询失败")
	}
	if row == nil {
		return nil, errScreenNotFound()
	}
	return row, nil
}

// detail 组装后台详情。
func (s *ScreenService) detail(ctx context.Context, id uint) (*ScreenDetail, error) {
	row, err := s.requireScreen(ctx, id)
	if err != nil {
		return nil, err
	}
	widgets, err := s.widgets.ListByScreen(ctx, id)
	if err != nil {
		return nil, errInternal("组件查询失败")
	}
	items := toWidgetItems(widgets)
	out := toScreenItem(row, int64(len(items)))
	out.OwnerName = s.resolveOwners(ctx, []uint{row.OwnerID})[row.OwnerID]
	return &ScreenDetail{ScreenItem: out, Widgets: items}, nil
}

// ownerIDsOfItems 取去重后的归属人 id；0 表示归属人缺失，不参与查询。
func ownerIDsOfItems(items []ScreenItem) []uint {
	seen := make(map[uint]struct{}, len(items))
	ids := make([]uint, 0, len(items))
	for _, it := range items {
		if it.OwnerID == 0 {
			continue
		}
		if _, ok := seen[it.OwnerID]; ok {
			continue
		}
		seen[it.OwnerID] = struct{}{}
		ids = append(ids, it.OwnerID)
	}
	return ids
}

// resolveOwners 批量解析显示名。未注入解析器或查询失败时返回空 map：
// ownerName 只是列表的补充信息，不值得让整页大屏因为一次名字查询失败而报 500。
func (s *ScreenService) resolveOwners(ctx context.Context, ids []uint) map[uint]string {
	if s.owners == nil || len(ids) == 0 {
		return nil
	}
	names, err := s.owners.ListNicknames(ctx, ids)
	if err != nil {
		return nil
	}
	return names
}

// validateScreenReq 返回字段级错误与补全默认值后的请求。excludeID 用于唯一性排除自身。
func (s *ScreenService) validateScreenReq(ctx context.Context, req ScreenReq, excludeID uint) ([]FieldError, ScreenReq) {
	var fe []FieldError
	add := func(field, msg string) { fe = append(fe, FieldError{Field: field, Message: msg}) }

	req.Name = strings.TrimSpace(req.Name)
	req.Code = strings.TrimSpace(req.Code)
	req.Category = strings.TrimSpace(req.Category)
	req.FitMode = strings.ToLower(strings.TrimSpace(req.FitMode))
	req.Theme = strings.ToLower(strings.TrimSpace(req.Theme))

	switch {
	case req.Name == "":
		add("name", "大屏名称不能为空")
	case len(req.Name) > 128:
		add("name", "大屏名称不能超过 128 个字符")
	}
	if req.Code != "" && !isScreenCode(req.Code) {
		add("code", "大屏编码只能由字母、数字、下划线和短横线组成，且不超过 64 个字符")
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
	// thumb 只接受本服务上传产生的 /api/files/screen/{name} 形态（DOC-04 §3.7），
	// 拒绝外链与任意 URL，避免列表卡片被指向第三方资源。
	req.Thumb = strings.TrimSpace(req.Thumb)
	switch {
	case req.Thumb == "":
	case len(req.Thumb) > 255:
		add("thumb", "简介图地址不能超过 255 个字符")
	case !strings.HasPrefix(req.Thumb, filestore.URLPrefix):
		add("thumb", "简介图地址不合法")
	}
	if len(req.Remark) > 255 {
		add("remark", "备注不能超过 255 个字符")
	}

	// 宽高为 0 视为未提供，回落 1920x1080；显式给出就必须落在 320~7680。
	if req.Width == 0 {
		req.Width = defaultScreenWidth
	}
	if req.Height == 0 {
		req.Height = defaultScreenHeight
	}
	if req.Width < MinCanvasEdge || req.Width > MaxCanvasEdge {
		add("width", fmt.Sprintf("画布宽度需在 %d~%d 之间", MinCanvasEdge, MaxCanvasEdge))
	}
	if req.Height < MinCanvasEdge || req.Height > MaxCanvasEdge {
		add("height", fmt.Sprintf("画布高度需在 %d~%d 之间", MinCanvasEdge, MaxCanvasEdge))
	}

	switch req.FitMode {
	case "":
		req.FitMode = entity.FitScale
	case entity.FitScale, entity.FitWidth, entity.FitHeight, entity.FitStretch:
	default:
		add("fitMode", "fitMode 只能是 scale、width、height 或 stretch")
	}
	switch req.Theme {
	case "":
		req.Theme = entity.ScreenThemeDark
	case entity.ScreenThemeDark, entity.ScreenThemeLight:
	default:
		add("theme", "theme 只能是 dark 或 light")
	}
	if req.RefreshInterval < 0 {
		add("refreshInterval", "刷新间隔不能为负数（秒），0 表示不自动刷新")
	}

	// 唯一性显式校验：name 只建普通索引（DOC-02 §3.3），code 虽为库级唯一，
	// 提前校验才能回 A0100 + fieldErrors 而不是 500。
	if req.Name != "" {
		if n, err := s.screens.CountByName(ctx, req.Name, excludeID); err != nil {
			add("name", "名称查重失败")
		} else if n > 0 {
			add("name", "大屏名称已存在")
		}
	}
	if req.Code != "" {
		if n, err := s.screens.CountByCode(ctx, req.Code, excludeID); err != nil {
			add("code", "编码查重失败")
		} else if n > 0 {
			add("code", "大屏编码已存在")
		}
	}
	return fe, req
}

// freeCode 生成未被占用的投放 UUIDv4 编码，最多试 8 次；仍冲突就是极端碰撞，报 B0100 让人重试。
func (s *ScreenService) freeCode(ctx context.Context) (string, error) {
	for i := 0; i < 8; i++ {
		code := idd.New()
		n, err := s.screens.CountByCode(ctx, code, 0)
		if err != nil {
			return "", errInternal("大屏编码查重失败")
		}
		if n == 0 {
			return code, nil
		}
	}
	return "", errInternal("大屏编码生成失败，请重试")
}

// freeCopyName 生成"副本"名称；同名时依次追加 2、3 …（名称唯一性由仓储校验，DOC-02 §3.3）。
// screens 由调用方传入：Copy 在事务内查重时必须用 WithTx(tx) 的仓储句柄，
// 否则 SQLite 下这条查询会排在未提交事务的写锁后面，直接卡死。
func (s *ScreenService) freeCopyName(ctx context.Context, screens *repository.ScreenRepo, srcName string) string {
	base := strings.TrimSuffix(srcName, "副本")
	base = strings.TrimSpace(base)
	if base == "" {
		base = "未命名大屏"
	}
	// 预留后缀空间，保证拼接后仍不超过 name 的 128 字符列宽。
	if len(base) > 120 {
		base = base[:120]
	}
	for i := 1; i < 100; i++ {
		candidate := base + "副本"
		if i > 1 {
			candidate = fmt.Sprintf("%s副本%d", base, i)
		}
		n, err := screens.CountByName(ctx, candidate, 0)
		if err != nil || n == 0 {
			return candidate
		}
	}
	return base + "副本-" + idd.Temp("")
}

func previewPath(code string) string { return fmt.Sprintf("/screen/%s/view", code) }

func toScreenItem(s *entity.BiScreen, widgetCount int64) ScreenItem {
	return ScreenItem{
		ID: s.ID, Name: s.Name, Code: s.Code, Category: s.Category,
		Width: s.Width, Height: s.Height,
		BgColor: s.BgColor, BgImage: s.BgImage, Thumb: s.Thumb,
		FitMode: s.FitMode, Theme: s.Theme, RefreshInterval: s.RefreshInterval,
		Status: s.Status, PublishAt: s.PublishAt, HasPublishToken: s.PublishToken != "",
		OwnerID: s.OwnerID, Remark: s.Remark,
		WidgetCount: widgetCount,
		CreatedAt:   s.CreatedAt, UpdatedAt: s.UpdatedAt,
	}
}

// isScreenCode 校验投放编码字符集：出现在 URL 里，必须免转义可直接拼接。
func isScreenCode(code string) bool {
	if code == "" || len(code) > 64 {
		return false
	}
	for i := 0; i < len(code); i++ {
		c := code[i]
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9', c == '_', c == '-':
		default:
			return false
		}
	}
	return true
}
