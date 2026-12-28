package service

import (
	"context"
	"fmt"
	"strings"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/repository"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/idd"
)

// WidgetItem 是组件的传输结构，与存储结构一一对应（DOC-04 §5.1）。
// tempId 只在前端新建组件时出现：保存后后端原样回传并配上真实 id。
type WidgetItem struct {
	ID         uint          `json:"id"`
	TempID     string        `json:"tempId,omitempty"`
	ScreenID   uint          `json:"screenId"`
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
	SortHint   int           `json:"sortHint"`
}

// SaveWidgetsReq 是 PUT /api/screens/{id}/widgets 的请求体（DOC-04 §3.8）：完整组件数组。
type SaveWidgetsReq struct {
	Widgets []WidgetItem `json:"widgets"`
}

// SaveWidgetsResp 除 DOC-04 §3.8 约定的 widgets 外，额外给出 tempId → 真实 id 的映射，
// 前端一次遍历即可完成本地回填，不必自己从列表里找。
type SaveWidgetsResp struct {
	Widgets []WidgetItem    `json:"widgets"`
	IDMap   map[string]uint `json:"idMap"`
}

// WidgetService 负责组件的全量保存与单组件维护（DOC-02 §5.9）。
type WidgetService struct {
	screens *repository.ScreenRepo
	widgets *repository.WidgetRepo
	audit   AuditLogger
}

// WithAudit 注入审计记录器（装配期调用；nil 时审计静默跳过）。
func (s *WidgetService) WithAudit(audit AuditLogger) *WidgetService {
	s.audit = audit
	return s
}

// NewWidgetService 由 di 装配。
func NewWidgetService(screens *repository.ScreenRepo, widgets *repository.WidgetRepo) *WidgetService {
	return &WidgetService{screens: screens, widgets: widgets}
}

// List 按 z 升序返回组件（GET /api/screens/{id}/widgets）。
func (s *WidgetService) List(ctx context.Context, screenID uint) ([]WidgetItem, error) {
	if _, err := s.requireScreen(ctx, screenID); err != nil {
		return nil, err
	}
	rows, err := s.widgets.ListByScreen(ctx, screenID)
	if err != nil {
		return nil, errInternal("组件查询失败")
	}
	return toWidgetItems(rows), nil
}

// Save 组件全量保存（DOC-04 §3.8 / DOC-02 §5.9）。
//
// 校验与写入顺序（任一步失败都不会留下半个组件）：
//  1. 大屏存在性 → B0520；
//  2. 请求体量：数量 ≤128、单组件 payload ≤256KB → A0100；
//  3. 逐项静态校验并**聚合**全部字段错误，一次返回，避免前端反复提交试错；
//  4. id 集合自检（同一 id 提交两次）与 datasetId 存在性 → A0100；
//  5. 进入事务：重取大屏（防并发删除）→ 读现有组件 → 提交项里的 id 不属于本屏则 A0100 回滚
//     → z 按数组下标归一化 → 物理删旧 + 批量插新 → 提交。
//
// 语义：带 id 更新、带 tempId（或两者都无）插入、库里有但数组里没有的删除。
func (s *WidgetService) Save(ctx context.Context, screenID uint, req SaveWidgetsReq) (*SaveWidgetsResp, error) {
	if _, err := s.requireScreen(ctx, screenID); err != nil {
		return nil, err
	}

	items := req.Widgets
	if len(items) > MaxWidgetsPerRequest {
		return nil, validationError(FieldError{
			Field:   "widgets",
			Message: fmt.Sprintf("单次最多保存 %d 个组件，当前 %d 个", MaxWidgetsPerRequest, len(items)),
		})
	}
	// 每屏组件数配额（widgetsPerScreen）与组件刷新间隔下限（minRefreshSec）。
	if err := checkWidgetsPerScreen(ctx, len(items)); err != nil {
		return nil, err
	}
	for i := range items {
		if err := checkWidgetRefreshInterval(ctx, items[i].DataConfig); err != nil {
			return nil, err
		}
	}

	var fe []FieldError
	seenID := make(map[uint]int, len(items))
	seenTemp := make(map[string]int, len(items))
	datasetIDs := make([]uint, 0, len(items))
	entries := make([]widgetEntry, len(items))

	for i := range items {
		item := items[i]
		item.Type = strings.TrimSpace(item.Type)
		item.Name = strings.TrimSpace(item.Name)
		item.TempID = strings.TrimSpace(item.TempID)

		fe = append(fe, validateWidgetFields(i, item)...)

		if item.ID != 0 {
			if first, dup := seenID[item.ID]; dup {
				fe = append(fe, FieldError{
					Field:   widgetField(i, "id"),
					Message: fmt.Sprintf("组件 id 重复提交，已在第 %d 个组件中出现", first+1),
				})
			}
			seenID[item.ID] = i
		}
		if item.TempID != "" {
			if first, dup := seenTemp[item.TempID]; dup {
				fe = append(fe, FieldError{
					Field:   widgetField(i, "tempId"),
					Message: fmt.Sprintf("tempId 重复提交，已在第 %d 个组件中出现", first+1),
				})
			}
			seenTemp[item.TempID] = i
		} else if item.ID == 0 {
			// 两者都无：后端生成 tempId 回填（DOC-04 §3.8 表格第 3 行）。
			item.TempID = idd.Temp("w")
		}

		if kind, dsID := parseDataConfig(item.DataConfig); kind == dataConfigKindDataset {
			if dsID == 0 {
				fe = append(fe, FieldError{Field: widgetField(i, "dataConfig.datasetId"), Message: "kind=dataset 时必须提供 datasetId"})
			} else {
				datasetIDs = append(datasetIDs, dsID)
			}
		}

		entries[i] = widgetEntry{item: item}
	}
	if len(fe) > 0 {
		return nil, validationError(fe...)
	}

	// dataConfig.kind=dataset 只做存在性校验，不校验权限（DOC-02 §5.9 第 5 条：取数时才校验）。
	if len(datasetIDs) > 0 {
		existing, err := s.widgets.ExistingDatasetIDs(ctx, datasetIDs)
		if err != nil {
			return nil, errInternal("数据集校验失败")
		}
		for i := range entries {
			if kind, dsID := parseDataConfig(entries[i].item.DataConfig); kind == dataConfigKindDataset {
				if !existing[dsID] {
					fe = append(fe, FieldError{
						Field:   widgetField(i, "dataConfig.datasetId"),
						Message: fmt.Sprintf("数据集 %d 不存在或已删除", dsID),
					})
				}
			}
		}
		if len(fe) > 0 {
			return nil, validationError(fe...)
		}
	}

	resp := &SaveWidgetsResp{IDMap: make(map[string]uint)}
	err := s.screens.Transaction(ctx, func(tx *gorm.DB) error {
		// 事务内重取大屏：校验与写入之间它可能已被别人删掉。
		if sc, err := s.screens.WithTx(tx).FindByID(ctx, screenID); err != nil {
			return err
		} else if sc == nil {
			return errScreenNotFound()
		}

		current, err := s.widgets.WithTx(tx).ListByScreen(ctx, screenID)
		if err != nil {
			return err
		}
		existing := make(map[uint]*entity.BiScreenWidget, len(current))
		for i := range current {
			existing[current[i].ID] = &current[i]
		}

		rows := make([]entity.BiScreenWidget, len(entries))
		for i := range entries {
			item := entries[i].item
			if item.ID != 0 {
				// id 不属于本屏（打错或跨屏搬运）→ A0100，整批回滚。
				if existing[item.ID] == nil {
					return validationError(FieldError{
						Field:   widgetField(i, "id"),
						Message: fmt.Sprintf("组件 %d 不属于当前大屏", item.ID),
					})
				}
			}
			row := entity.BiScreenWidget{
				ScreenID:       screenID,
				Type:           item.Type,
				Name:           item.Name,
				X:              item.X,
				Y:              item.Y,
				W:              item.W,
				H:              item.H,
				Locked:         item.Locked,
				Hidden:         item.Hidden,
				OptionJSON:     jsonOrDefault(item.Option),
				DataConfigJSON: jsonOrDefault(item.DataConfig),
				SortHint:       item.Z, // 保留前端原始 z，便于排查层序漂移
			}
			// z 由数组顺序归一化：前端传的 z 一律忽略，保存后按 z 升序读回即数组顺序。
			row.Z = i + 1
			row.ID = item.ID
			rows[i] = row
		}

		if err := s.widgets.Replace(tx, screenID, rows); err != nil {
			return err
		}

		out := make([]WidgetItem, len(rows))
		for i := range rows {
			out[i] = toWidgetItem(&rows[i], entries[i].item.TempID)
			if rows[i].ID == 0 {
				return errInternal("组件保存后未取得主键")
			}
			if tempID := entries[i].item.TempID; tempID != "" {
				resp.IDMap[tempID] = rows[i].ID
			}
		}
		resp.Widgets = out
		return nil
	})
	if err != nil {
		return nil, passThroughBizError(err, "组件保存失败")
	}
	if resp.Widgets == nil {
		resp.Widgets = []WidgetItem{}
	}
	auditWrite(ctx, s.audit, ActWidgetSave, "全量保存组件 screenId=%d count=%d", screenID, len(resp.Widgets))
	return resp, nil
}

// Create 新增单个组件（DOC-04 §3.1 #49），z 追加到末尾。
func (s *WidgetService) Create(ctx context.Context, screenID uint, in WidgetItem) (*WidgetItem, error) {
	if _, err := s.requireScreen(ctx, screenID); err != nil {
		return nil, err
	}
	if err := checkWidgetRefreshInterval(ctx, in.DataConfig); err != nil {
		return nil, err
	}
	if entitlementEnforced(ctx) {
		count, err := s.widgets.CountByScreen(ctx, screenID)
		if err != nil {
			return nil, errInternal("组件数量统计失败")
		}
		if err := checkWidgetsPerScreen(ctx, int(count)+1); err != nil {
			return nil, err
		}
	}
	in.ID = 0
	in.ScreenID = screenID
	if in.Z == 0 {
		z, err := s.widgets.NextZ(ctx, screenID)
		if err != nil {
			return nil, errInternal("组件层级计算失败")
		}
		in.Z = z
	}
	if fe := validateWidgetFields(0, in); len(fe) > 0 {
		return nil, validationError(fe...)
	}

	row := &entity.BiScreenWidget{
		ScreenID:       screenID,
		Type:           in.Type,
		Name:           in.Name,
		X:              in.X,
		Y:              in.Y,
		W:              in.W,
		H:              in.H,
		Z:              in.Z,
		Locked:         in.Locked,
		Hidden:         in.Hidden,
		OptionJSON:     jsonOrDefault(in.Option),
		DataConfigJSON: jsonOrDefault(in.DataConfig),
		SortHint:       in.Z,
	}
	if err := s.widgets.Create(ctx, row); err != nil {
		return nil, errInternal("组件创建失败")
	}
	out := toWidgetItem(row, in.TempID)
	auditWrite(ctx, s.audit, ActWidgetCreate, "创建组件 screenId=%d widgetId=%d type=%s", screenID, out.ID, out.Type)
	return &out, nil
}

// Update 更新单个组件（DOC-04 §3.1 #50）。只改传入的这一个组件，不触碰其它组件的 z。
func (s *WidgetService) Update(ctx context.Context, screenID, widgetID uint, in WidgetItem) (*WidgetItem, error) {
	if _, err := s.requireScreen(ctx, screenID); err != nil {
		return nil, err
	}
	cur, err := s.widgets.FindByID(ctx, screenID, widgetID)
	if err != nil {
		return nil, errInternal("组件查询失败")
	}
	if cur == nil {
		return nil, errcode.New(errcode.A0400, errcode.WithMsg("组件不存在"))
	}
	if err := checkWidgetRefreshInterval(ctx, in.DataConfig); err != nil {
		return nil, err
	}

	in.ID = widgetID
	in.ScreenID = screenID
	if in.Type == "" {
		in.Type = cur.Type
	}
	if in.Z == 0 {
		in.Z = cur.Z
	}
	if fe := validateWidgetFields(0, in); len(fe) > 0 {
		return nil, validationError(fe...)
	}

	cols := map[string]any{
		"type": in.Type, "name": in.Name,
		"x": in.X, "y": in.Y, "w": in.W, "h": in.H, "z": in.Z,
		"locked": in.Locked, "hidden": in.Hidden,
		"option_json": jsonOrDefault(in.Option), "data_config_json": jsonOrDefault(in.DataConfig),
	}
	if err := s.widgets.Update(ctx, screenID, widgetID, cols); err != nil {
		return nil, errInternal("组件更新失败")
	}
	cur, err = s.widgets.FindByID(ctx, screenID, widgetID)
	if err != nil || cur == nil {
		return nil, errInternal("组件更新后读取失败")
	}
	out := toWidgetItem(cur, in.TempID)
	auditWrite(ctx, s.audit, ActWidgetUpdate, "更新组件 screenId=%d widgetId=%d type=%s", screenID, widgetID, out.Type)
	return &out, nil
}

// Delete 删除单个组件（DOC-04 §3.1 #51），物理删除。
func (s *WidgetService) Delete(ctx context.Context, screenID, widgetID uint) error {
	if _, err := s.requireScreen(ctx, screenID); err != nil {
		return err
	}
	deleted, err := s.widgets.Delete(ctx, screenID, widgetID)
	if err != nil {
		return errInternal("组件删除失败")
	}
	if !deleted {
		return errcode.New(errcode.A0400, errcode.WithMsg("组件不存在"))
	}
	auditWrite(ctx, s.audit, ActWidgetDelete, "删除组件 screenId=%d widgetId=%d", screenID, widgetID)
	return nil
}

func (s *WidgetService) requireScreen(ctx context.Context, id uint) (*entity.BiScreen, error) {
	row, err := s.screens.FindByID(ctx, id)
	if err != nil {
		return nil, errInternal("大屏查询失败")
	}
	if row == nil {
		return nil, errScreenNotFound()
	}
	return row, nil
}

// widgetEntry 保存校验期间的条目，避免事务内外两份切片下标错位。
type widgetEntry struct {
	item WidgetItem
}

const (
	dataConfigKindStatic  = "static"
	dataConfigKindDataset = "dataset"
)

// validateWidgetFields 单组件静态校验（DOC-04 §5.1、DOC-02 §5.9 第 5 条）。
// 全部错误一次返回：字段名带数组下标，前端能直接定位到第几个组件。
func validateWidgetFields(i int, item WidgetItem) []FieldError {
	var fe []FieldError
	add := func(field, msg string) { fe = append(fe, FieldError{Field: widgetField(i, field), Message: msg}) }

	switch {
	case item.Type == "":
		add("type", "组件类型不能为空")
	case len(item.Type) > MaxWidgetTypeLen:
		add("type", fmt.Sprintf("组件类型不能超过 %d 个字符", MaxWidgetTypeLen))
	}
	// type 不做枚举校验：前端新增组件不必改后端（DOC-04 §5.1）。
	if len(item.Name) > MaxWidgetNameLen {
		add("name", fmt.Sprintf("组件名称不能超过 %d 个字符", MaxWidgetNameLen))
	}
	if item.X < 0 {
		add("x", "组件横坐标不能为负")
	}
	if item.Y < 0 {
		add("y", "组件纵坐标不能为负")
	}
	if item.W < MinWidgetEdge {
		add("w", fmt.Sprintf("组件宽度不能小于 %d 像素", MinWidgetEdge))
	}
	if item.H < MinWidgetEdge {
		add("h", fmt.Sprintf("组件高度不能小于 %d 像素", MinWidgetEdge))
	}
	if size := len(item.Option) + len(item.DataConfig); size > MaxWidgetPayloadBytes {
		add("option", fmt.Sprintf("option 与 dataConfig 合计 %d 字节，超过 %dKB 上限", size, MaxWidgetPayloadBytes/1024))
	}
	return fe
}

// jsonOrDefault 把缺省的 JSON 字段归一化成空对象 {}。
// types.JSONRaw.Value() 只在写库那一刻兜底成 {}，而服务层的响应是从内存实体拼的，
// 不显式归一化就会把 "" 回传前端（DOC-04 §5.1 里 option/dataConfig 恒为对象）。
// 非空内容原样返回，保证逐字节透传。
func jsonOrDefault(raw types.JSONRaw) types.JSONRaw {
	if raw.IsEmpty() {
		return types.JSONRaw("{}")
	}
	return raw
}

// parseDataConfig 取出 kind 与 datasetId；kind 缺省按 static 处理（DOC-04 §5.1）。
func parseDataConfig(raw types.JSONRaw) (kind string, datasetID uint) {
	m := raw.ToMap()
	if m == nil {
		return dataConfigKindStatic, 0
	}
	kind = dataConfigKindStatic
	if k, ok := m["kind"].(string); ok && strings.TrimSpace(k) != "" {
		kind = strings.TrimSpace(k)
	}
	switch v := m["datasetId"].(type) {
	case float64:
		datasetID = uint(v)
	case int:
		datasetID = uint(v)
	case int64:
		datasetID = uint(v)
	}
	return kind, datasetID
}

func toWidgetItems(rows []entity.BiScreenWidget) []WidgetItem {
	out := make([]WidgetItem, 0, len(rows))
	for i := range rows {
		out = append(out, toWidgetItem(&rows[i], ""))
	}
	return out
}

func toWidgetItem(w *entity.BiScreenWidget, tempID string) WidgetItem {
	return WidgetItem{
		ID: w.ID, TempID: tempID, ScreenID: w.ScreenID,
		Type: w.Type, Name: w.Name,
		X: w.X, Y: w.Y, W: w.W, H: w.H, Z: w.Z,
		Locked: w.Locked, Hidden: w.Hidden,
		Option:     w.OptionJSON,
		DataConfig: w.DataConfigJSON,
		SortHint:   w.SortHint,
	}
}
