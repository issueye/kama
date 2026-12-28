package service

import (
	"context"
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/repository"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
)

// 公告取值边界（DOC-04 §3.16 校验规则）。
const (
	MaxAnnouncementContent = 1000
	MinAnnounceSpeed       = 5
	MaxAnnounceSpeed       = 120
	MinAnnounceFontSize    = 10
	MaxAnnounceFontSize    = 32
)

// AnnouncementPayload 是新建 / 修改公告的请求体（DOC-04 §3.16 #80/#81）。
type AnnouncementPayload struct {
	Title     string     `json:"title"`
	Content   string     `json:"content"`
	Scope     string     `json:"scope"`
	ScreenIDs []uint     `json:"screenIds"`
	BgColor   string     `json:"bgColor"`
	TextColor string     `json:"textColor"`
	FontSize  int        `json:"fontSize"`
	Speed     int        `json:"speed"`
	Position  string     `json:"position"`
	Sort      int        `json:"sort"`
	StartAt   *time.Time `json:"startAt"`
	EndAt     *time.Time `json:"endAt"`
}

// AnnouncementQuery 是列表筛选入参（与 pagex.Page 一并由 handler 绑定）。
type AnnouncementQuery struct {
	Keyword string `form:"keyword"`
	Status  *int   `form:"status"`
}

// AnnouncementItem 是公告列表项（DOC-04 §3.16）。
type AnnouncementItem struct {
	ID        uint       `json:"id"`
	Title     string     `json:"title"`
	Content   string     `json:"content"`
	Scope     string     `json:"scope"`
	ScreenIDs []uint     `json:"screenIds"`
	BgColor   string     `json:"bgColor"`
	TextColor string     `json:"textColor"`
	FontSize  int        `json:"fontSize"`
	Speed     int        `json:"speed"`
	Position  string     `json:"position"`
	Sort      int        `json:"sort"`
	StartAt   *time.Time `json:"startAt"`
	EndAt     *time.Time `json:"endAt"`
	Status    int        `json:"status"`
	CreatorID uint       `json:"creatorId"`
	CreatedAt time.Time  `json:"createdAt"`
	UpdatedAt time.Time  `json:"updatedAt"`
}

// ActiveAnnouncementItem 是投放页 active 接口的展示项：只带渲染所需字段。
type ActiveAnnouncementItem struct {
	ID        uint   `json:"id"`
	Content   string `json:"content"`
	BgColor   string `json:"bgColor"`
	TextColor string `json:"textColor"`
	FontSize  int    `json:"fontSize"`
	Speed     int    `json:"speed"`
	Position  string `json:"position"`
}

// AnnouncementService 负责公告管理的全部业务规则。
type AnnouncementService struct {
	announcements *repository.AnnouncementRepo
	audit         AuditLogger
}

// WithAudit 注入审计记录器（装配期调用；nil 时审计静默跳过）。
func (s *AnnouncementService) WithAudit(audit AuditLogger) *AnnouncementService {
	s.audit = audit
	return s
}

// NewAnnouncementService 由 di 装配。
func NewAnnouncementService(announcements *repository.AnnouncementRepo) *AnnouncementService {
	return &AnnouncementService{announcements: announcements}
}

func errAnnouncementNotFound() *errcode.BizError { return errcode.New(bizcode.B0525) }

// List 分页列表。
func (s *AnnouncementService) List(ctx context.Context, p pagex.Page, q AnnouncementQuery) (*pagex.PageResult[AnnouncementItem], error) {
	p.Normalize()
	rows, total, err := s.announcements.List(ctx, p, repository.AnnouncementFilter{
		Keyword: q.Keyword, Status: q.Status,
	})
	if err != nil {
		return nil, errInternal("公告列表查询失败")
	}
	list := make([]AnnouncementItem, 0, len(rows))
	for i := range rows {
		list = append(list, toAnnouncementItem(&rows[i]))
	}
	out := pagex.NewPageResult(list, total, p)
	// 超出授权数量的部分不对外展示
	quota.ClipPage(ctx, quotaKeyAnnouncement, &out, p)
	return &out, nil
}

// Get 公告详情。
func (s *AnnouncementService) Get(ctx context.Context, id uint) (*AnnouncementItem, error) {
	row, err := s.announcements.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("公告查询失败")
	}
	if row == nil {
		return nil, errAnnouncementNotFound()
	}
	item := toAnnouncementItem(row)
	return &item, nil
}

// Create 新建公告。
func (s *AnnouncementService) Create(ctx context.Context, creatorID uint, req AnnouncementPayload) (*AnnouncementItem, error) {
	if fe := validateAnnouncementPayload(req); len(fe) > 0 {
		return nil, validationError(fe...)
	}

	row := &entity.BiAnnouncement{
		Title: strings.TrimSpace(req.Title), Content: strings.TrimSpace(req.Content),
		Scope: normalizeAnnounceScope(req.Scope), ScreenIDs: marshalAnnounceScreenIDs(req.ScreenIDs),
		BgColor: strings.TrimSpace(req.BgColor), TextColor: strings.TrimSpace(req.TextColor),
		FontSize: normalizeAnnounceFontSize(req.FontSize), Speed: normalizeAnnounceSpeed(req.Speed),
		Position: normalizeAnnouncePosition(req.Position), Sort: req.Sort,
		StartAt: req.StartAt, EndAt: req.EndAt,
		Status: entity.StatusEnabled, CreatorID: creatorID,
	}
	if err := s.announcements.Create(ctx, row); err != nil {
		return nil, errInternal("公告创建失败")
	}
	auditWrite(ctx, s.audit, ActAnnouncementCreate, "创建公告 id=%d title=%s", row.ID, row.Title)
	item := toAnnouncementItem(row)
	return &item, nil
}

// Update 修改公告（全字段补丁语义；ScreenIDs 提供 nil 表示不改，空数组即清空为指定空集）。
func (s *AnnouncementService) Update(ctx context.Context, id uint, req AnnouncementPayload) (*AnnouncementItem, error) {
	cur, err := s.announcements.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("公告查询失败")
	}
	if cur == nil {
		return nil, errAnnouncementNotFound()
	}
	if fe := validateAnnouncementPayload(req); len(fe) > 0 {
		return nil, validationError(fe...)
	}
	cols := map[string]any{
		"title": strings.TrimSpace(req.Title), "content": strings.TrimSpace(req.Content),
		"scope":    normalizeAnnounceScope(req.Scope),
		"bg_color": strings.TrimSpace(req.BgColor), "text_color": strings.TrimSpace(req.TextColor),
		"font_size": normalizeAnnounceFontSize(req.FontSize), "speed": normalizeAnnounceSpeed(req.Speed),
		"position": normalizeAnnouncePosition(req.Position), "sort": req.Sort,
		"start_at": req.StartAt, "end_at": req.EndAt,
	}
	if req.ScreenIDs != nil {
		cols["screen_ids_json"] = marshalAnnounceScreenIDs(req.ScreenIDs)
	}
	if err := s.announcements.Update(ctx, id, cols); err != nil {
		return nil, errInternal("公告更新失败")
	}
	auditWrite(ctx, s.audit, ActAnnouncementUpdate, "更新公告 id=%d title=%s", id, strings.TrimSpace(req.Title))
	return s.Get(ctx, id)
}

// UpdateStatus 启用 / 停用公告。
func (s *AnnouncementService) UpdateStatus(ctx context.Context, id uint, status int) error {
	if status != entity.StatusEnabled && status != entity.StatusDisabled {
		return validationError(FieldError{Field: "status", Message: "状态取值不合法"})
	}
	cur, err := s.announcements.FindByID(ctx, id)
	if err != nil {
		return errInternal("公告查询失败")
	}
	if cur == nil {
		return errAnnouncementNotFound()
	}
	if err := s.announcements.Update(ctx, id, map[string]any{"status": status}); err != nil {
		return errInternal("公告状态更新失败")
	}
	auditWrite(ctx, s.audit, ActAnnouncementStatus, "启停公告 id=%d status=%d", id, status)
	return nil
}

// Delete 软删除公告。
func (s *AnnouncementService) Delete(ctx context.Context, id uint) error {
	deleted, err := s.announcements.Delete(ctx, id)
	if err != nil {
		return errInternal("公告删除失败")
	}
	if !deleted {
		return errAnnouncementNotFound()
	}
	auditWrite(ctx, s.audit, ActAnnouncementDelete, "删除公告 id=%d", id)
	return nil
}

// ActiveForScreen 返回某大屏当前应展示的公告：
// 启用态 + 时间窗内 + （全部大屏 或 圈选列表包含该大屏），按 sort 升序输出渲染项。
func (s *AnnouncementService) ActiveForScreen(ctx context.Context, screenID uint) ([]ActiveAnnouncementItem, error) {
	rows, err := s.announcements.ListEnabled(ctx)
	if err != nil {
		return nil, errInternal("公告查询失败")
	}
	now := time.Now()
	items := make([]ActiveAnnouncementItem, 0, len(rows))
	for i := range rows {
		row := &rows[i]
		if !announceInWindow(row, now) || !announceTargetsScreen(row, screenID) {
			continue
		}
		items = append(items, ActiveAnnouncementItem{
			ID: row.ID, Content: row.Content,
			BgColor: row.BgColor, TextColor: row.TextColor,
			FontSize: row.FontSize, Speed: row.Speed, Position: row.Position,
		})
	}
	return items, nil
}

// announceInWindow 判断时间窗：start/end 均可空，窗口为闭区间。
func announceInWindow(a *entity.BiAnnouncement, now time.Time) bool {
	if a.StartAt != nil && now.Before(*a.StartAt) {
		return false
	}
	if a.EndAt != nil && now.After(*a.EndAt) {
		return false
	}
	return true
}

// announceTargetsScreen 判断公告是否面向该大屏：scope=all 直接生效，specified 看圈选列表。
func announceTargetsScreen(a *entity.BiAnnouncement, screenID uint) bool {
	if a.Scope == entity.AnnounceScopeAll {
		return true
	}
	for _, id := range unmarshalAnnounceScreenIDs(a.ScreenIDs) {
		if id == screenID {
			return true
		}
	}
	return false
}

func validateAnnouncementPayload(req AnnouncementPayload) []FieldError {
	var fe []FieldError
	add := func(field, msg string) { fe = append(fe, FieldError{Field: field, Message: msg}) }

	switch {
	case strings.TrimSpace(req.Title) == "":
		add("title", "公告标题不能为空")
	case len([]rune(req.Title)) > 128:
		add("title", "公告标题不能超过 128 个字符")
	}
	switch {
	case strings.TrimSpace(req.Content) == "":
		add("content", "公告内容不能为空")
	case len([]rune(req.Content)) > MaxAnnouncementContent:
		add("content", "公告内容不能超过 1000 个字符")
	}
	scope := normalizeAnnounceScope(req.Scope)
	if scope == entity.AnnounceScopeSpecified {
		seen := map[uint]struct{}{}
		for _, id := range req.ScreenIDs {
			if id == 0 {
				add("screenIds", "大屏 ID 必须为正整数")
				break
			}
			if _, dup := seen[id]; dup {
				add("screenIds", "大屏 ID 重复")
				break
			}
			seen[id] = struct{}{}
		}
		if len(req.ScreenIDs) == 0 {
			add("screenIds", "指定大屏范围时至少选择 1 块大屏")
		}
	}
	if sp := req.Speed; sp != 0 && (sp < MinAnnounceSpeed || sp > MaxAnnounceSpeed) {
		add("speed", "滚动速度必须在 "+strconv.Itoa(MinAnnounceSpeed)+"~"+strconv.Itoa(MaxAnnounceSpeed)+" 秒之间")
	}
	if fs := req.FontSize; fs != 0 && (fs < MinAnnounceFontSize || fs > MaxAnnounceFontSize) {
		add("fontSize", "字号必须在 "+strconv.Itoa(MinAnnounceFontSize)+"~"+strconv.Itoa(MaxAnnounceFontSize)+" 之间")
	}
	if req.StartAt != nil && req.EndAt != nil && req.EndAt.Before(*req.StartAt) {
		add("endAt", "结束时间不能早于开始时间")
	}
	return fe
}

func normalizeAnnounceScope(scope string) string {
	if strings.TrimSpace(scope) == entity.AnnounceScopeSpecified {
		return entity.AnnounceScopeSpecified
	}
	return entity.AnnounceScopeAll
}

func normalizeAnnouncePosition(position string) string {
	if strings.TrimSpace(position) == entity.AnnouncePositionBottom {
		return entity.AnnouncePositionBottom
	}
	return entity.AnnouncePositionTop
}

func normalizeAnnounceSpeed(speed int) int {
	if speed < MinAnnounceSpeed || speed > MaxAnnounceSpeed {
		return 20
	}
	return speed
}

func normalizeAnnounceFontSize(size int) int {
	if size < MinAnnounceFontSize || size > MaxAnnounceFontSize {
		return 14
	}
	return size
}

func marshalAnnounceScreenIDs(ids []uint) types.JSONRaw {
	clean := make([]uint, 0, len(ids))
	for _, id := range ids {
		if id != 0 {
			clean = append(clean, id)
		}
	}
	buf, err := json.Marshal(clean)
	if err != nil {
		return types.JSONRaw("[]")
	}
	return types.JSONRaw(buf)
}

func unmarshalAnnounceScreenIDs(raw types.JSONRaw) []uint {
	if raw.IsEmpty() {
		return nil
	}
	var out []uint
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil
	}
	return out
}

func toAnnouncementItem(a *entity.BiAnnouncement) AnnouncementItem {
	return AnnouncementItem{
		ID: a.ID, Title: a.Title, Content: a.Content,
		Scope: a.Scope, ScreenIDs: unmarshalAnnounceScreenIDs(a.ScreenIDs),
		BgColor: a.BgColor, TextColor: a.TextColor,
		FontSize: a.FontSize, Speed: a.Speed, Position: a.Position, Sort: a.Sort,
		StartAt: a.StartAt, EndAt: a.EndAt, Status: a.Status, CreatorID: a.CreatorID,
		CreatedAt: a.CreatedAt, UpdatedAt: a.UpdatedAt,
	}
}
