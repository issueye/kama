package service

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"

	"bi/internal/bizcode"
	"bi/internal/driver"
	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/repository"
	"bi/internal/script"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
)

// DatasetReq 是数据集新增/修改入参（DOC-04 §3.6）。
// Fields 为空时保存前自动 analyze 推断；传了则视为人工覆盖。
type DatasetReq struct {
	Name         string                `json:"name"`
	DataSourceID uint                  `json:"datasourceId"`
	SQLText      string                `json:"sqlText"`
	Params       []driver.DatasetParam `json:"params"`
	Fields       []driver.Column       `json:"fields,omitempty"`
	Status       *int                  `json:"status,omitempty"`
	Remark       string                `json:"remark"`
}

// DatasetResp 是数据集出参；params/fields 的 JSON 键与 DOC-04 §3.6 对齐。
type DatasetResp struct {
	ID             uint                  `json:"id"`
	Name           string                `json:"name"`
	DataSourceID   uint                  `json:"datasourceId"`
	DataSourceName string                `json:"datasourceName"`
	DataSourceType string                `json:"datasourceType"`
	SQLText        string                `json:"sqlText"`
	Params         []driver.DatasetParam `json:"params"`
	Fields         []driver.Column       `json:"fields"`
	Status         int                   `json:"status"`
	Remark         string                `json:"remark"`
	CreatorID      uint                  `json:"creatorId"`
	CreatedAt      time.Time             `json:"createdAt"`
	UpdatedAt      time.Time             `json:"updatedAt"`
}

// DatasetQuery 是列表过滤条件。
type DatasetQuery struct {
	Keyword      string
	DataSourceID *uint
	Status       *int
	Page         pagex.Page
}

// AnalyzeReq 是字段推断入参（DOC-04 §3.6 #37）。
type AnalyzeReq struct {
	DataSourceID uint           `json:"datasourceId"`
	SQLText      string         `json:"sqlText"`
	Params       map[string]any `json:"params"`
}

// TestScriptReq 是脚本数据集在线调试入参（DOC-04 §3.6）。
type TestScriptReq struct {
	Script string         `json:"script"`
	Params map[string]any `json:"params"`
}

type DatasetService struct {
	repo      *repository.DatasetRepo
	dsRepo    *repository.DataSourceRepo
	dsSvc     *DataSourceService
	query     *QueryService
	scriptEng *script.Engine
	audit     AuditLogger
}

func NewDatasetService(repo *repository.DatasetRepo, dsRepo *repository.DataSourceRepo,
	dsSvc *DataSourceService, query *QueryService, scriptEng *script.Engine, audit ...AuditLogger) *DatasetService {
	s := &DatasetService{repo: repo, dsRepo: dsRepo, dsSvc: dsSvc, query: query, scriptEng: scriptEng}
	if len(audit) > 0 {
		s.audit = audit[0]
	}
	return s
}

// checkDatasetFeature 按数据源类型执行功能键判定：script 数据集需 script_engine、
// http 数据集需 http_datasource，其余类型不涉及版本功能。
func checkDatasetFeature(ctx context.Context, dsType string) error {
	switch dsType {
	case entity.DSScript:
		return requireFeature(ctx, featureScriptEngine, "脚本引擎")
	case entity.DSHTTP:
		return requireFeature(ctx, featureHTTPDatasource, "HTTP 数据源")
	}
	return nil
}

// Create 新建数据集：SQL 先过 Guard（含 DROP 等直接 B0511），再尽力 analyze 字段。
func (s *DatasetService) Create(ctx context.Context, uid uint, req DatasetReq) (*DatasetResp, error) {
	if err := s.validate(&req); err != nil {
		return nil, err
	}
	if n, err := s.repo.CountByName(ctx, req.Name, 0); err != nil {
		return nil, dbErr(err)
	} else if n > 0 {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("数据集名称已存在: "+req.Name))
	}
	ds, err := s.dsSvc.GetEntity(ctx, req.DataSourceID)
	if err != nil {
		return nil, err
	}
	if err := checkDatasetFeature(ctx, ds.Type); err != nil {
		return nil, err
	}

	fields := s.inferFields(ctx, req, req.Params)
	paramsJSON, fieldsJSON, err := marshalDatasetJSONs(req.Params, fields)
	if err != nil {
		return nil, err
	}
	d := &entity.BiDataSet{
		Name: req.Name, DataSourceID: req.DataSourceID, SQLText: req.SQLText,
		ParamsJSON: paramsJSON, FieldsJSON: fieldsJSON,
		Status: statusOf(req.Status), Remark: req.Remark, CreatorID: uid,
	}
	if err := s.repo.Create(ctx, d); err != nil {
		return nil, dbErr(err)
	}
	if d.Status == entity.StatusDisabled {
		if err := s.repo.SetStatus(ctx, d.ID, entity.StatusDisabled); err != nil {
			return nil, dbErr(err)
		}
	}
	auditWrite(ctx, s.audit, ActDatasetCreate, "创建数据集 id=%d name=%s datasourceId=%d", d.ID, d.Name, d.DataSourceID)
	return s.Get(ctx, d.ID)
}

// Update 修改数据集；未显式给 Fields 时重新推断（推断失败保留旧字段）。
func (s *DatasetService) Update(ctx context.Context, id uint, req DatasetReq) (*DatasetResp, error) {
	existing, err := s.GetEntity(ctx, id)
	if err != nil {
		return nil, err
	}
	if err := s.validate(&req); err != nil {
		return nil, err
	}
	if n, err := s.repo.CountByName(ctx, req.Name, id); err != nil {
		return nil, dbErr(err)
	} else if n > 0 {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("数据集名称已存在: "+req.Name))
	}
	ds, err := s.dsSvc.GetEntity(ctx, req.DataSourceID)
	if err != nil {
		return nil, err
	}
	if err := checkDatasetFeature(ctx, ds.Type); err != nil {
		return nil, err
	}

	fields := s.inferFields(ctx, req, req.Params)
	if len(fields) == 0 {
		fields = parseColumns(existing.FieldsJSON) // 推断失败兜底：保留旧元数据
	}
	paramsJSON, fieldsJSON, err := marshalDatasetJSONs(req.Params, fields)
	if err != nil {
		return nil, err
	}
	d := *existing
	d.Name, d.DataSourceID, d.SQLText = req.Name, req.DataSourceID, req.SQLText
	d.ParamsJSON, d.FieldsJSON = paramsJSON, fieldsJSON
	d.Status, d.Remark = statusOf(req.Status), req.Remark
	if err := s.repo.Update(ctx, &d); err != nil {
		return nil, dbErr(err)
	}
	auditWrite(ctx, s.audit, ActDatasetUpdate, "更新数据集 id=%d name=%s", id, req.Name)
	return s.Get(ctx, id)
}

// GetEntity 找不到 → A0400。
func (s *DatasetService) GetEntity(ctx context.Context, id uint) (*entity.BiDataSet, error) {
	d, err := s.repo.Get(ctx, id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errcode.New(errcode.A0400, errcode.WithMsg("数据集不存在"))
		}
		return nil, dbErr(err)
	}
	return d, nil
}

// Get 详情（含数据源名称/类型）。
func (s *DatasetService) Get(ctx context.Context, id uint) (*DatasetResp, error) {
	d, err := s.GetEntity(ctx, id)
	if err != nil {
		return nil, err
	}
	dsName, dsType := s.dataSourceBrief(ctx, d.DataSourceID)
	return toDatasetResp(d, dsName, dsType), nil
}

// Page 列表：批量补数据源名，避免循环查询（DOC-02 §10）。
func (s *DatasetService) Page(ctx context.Context, q DatasetQuery) (*pagex.PageResult[DatasetResp], error) {
	q.Page.Normalize()
	list, total, err := s.repo.List(ctx, repository.DatasetFilter{
		Keyword: q.Keyword, DataSourceID: q.DataSourceID, Status: q.Status, Page: q.Page,
	})
	if err != nil {
		return nil, dbErr(err)
	}
	idset := make([]uint, 0, len(list))
	for i := range list {
		idset = append(idset, list[i].DataSourceID)
	}
	briefs := s.dataSourceBriefs(ctx, idset)

	out := make([]DatasetResp, 0, len(list))
	for i := range list {
		b := briefs[list[i].DataSourceID]
		out = append(out, *toDatasetResp(&list[i], b.name, b.dsType))
	}
	result := pagex.NewPageResult(out, total, q.Page)
	// 超出授权数量的部分不对外展示
	quota.ClipPage(ctx, quotaKeyDataset, &result, q.Page)
	return &result, nil
}

// Options 组件绑定下拉：精简字段但保留 params/fields（DOC-04 §3.1 #32）。
func (s *DatasetService) Options(ctx context.Context) ([]DatasetResp, error) {
	list, err := s.repo.Options(ctx)
	if err != nil {
		return nil, dbErr(err)
	}
	out := make([]DatasetResp, 0, len(list))
	for i := range list {
		out = append(out, *toDatasetResp(&list[i], "", ""))
	}
	return out, nil
}

// Delete 删除；被组件引用 → B0503 语义复用 + data.refCount（DOC-04 §3.6）。
func (s *DatasetService) Delete(ctx context.Context, id uint) error {
	if _, err := s.GetEntity(ctx, id); err != nil {
		return err
	}
	n, err := s.repo.CountWidgetRefs(ctx, id)
	if err != nil {
		return dbErr(err)
	}
	if n > 0 {
		return errcode.New(bizcode.B0503,
			errcode.WithMsg("数据集被组件引用，无法删除"),
			errcode.WithData(map[string]any{"refCount": n}))
	}
	if err := s.repo.Delete(ctx, id); err != nil {
		return dbErr(err)
	}
	auditWrite(ctx, s.audit, ActDatasetDelete, "删除数据集 id=%d", id)
	return nil
}

// Analyze 用 guard 校验后零行试跑，推断字段列表（DOC-04 §3.6 #37）。
func (s *DatasetService) Analyze(ctx context.Context, req AnalyzeReq) ([]driver.Column, error) {
	cols, err := s.analyze(ctx, req.DataSourceID, req.SQLText, nil, req.Params)
	if err != nil {
		return nil, err
	}
	if cols == nil {
		cols = []driver.Column{}
	}
	return cols, nil
}

// Preview 数据预览：limit 收敛在 maxRows 内（DOC-04 §3.6 #38）。
func (s *DatasetService) Preview(ctx context.Context, id uint, params map[string]any, limit int) (*driver.QueryResult, error) {
	return s.query.Preview(ctx, id, params, limit)
}

// Execute 动态执行数据集（供大屏与外部 HTTP API 调用，DOC-04 §3.6）。
func (s *DatasetService) Execute(ctx context.Context, id uint, req QueryReq) (*driver.QueryResult, error) {
	return s.query.QueryDataset(ctx, id, req)
}

// TestScript 脚本在线调试（DOC-04 §3.6）。
func (s *DatasetService) TestScript(ctx context.Context, req TestScriptReq) (*script.ScriptResult, error) {
	if err := requireFeature(ctx, featureScriptEngine, "脚本引擎"); err != nil {
		return nil, err
	}
	if s.scriptEng == nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("脚本引擎未初始化"))
	}
	return s.scriptEng.Execute(ctx, req.Script, req.Params)
}

// analyze 内部实现：declared 为数据集已声明参数（保存时自动推断用），nil 表示仅靠 values。
func (s *DatasetService) analyze(ctx context.Context, dsID uint, sqlText string,
	declared []driver.DatasetParam, values map[string]any) ([]driver.Column, error) {
	ds, pwd, err := s.dsSvc.Plain(ctx, dsID)
	if err != nil {
		// 分析场景允许数据源被禁用以外的一切失败；禁用同样报 B0502
		return nil, err
	}
	if err := checkDatasetFeature(ctx, ds.Type); err != nil {
		return nil, err
	}

	if ds.Type == entity.DSScript {
		if s.scriptEng == nil {
			return nil, errcode.New(errcode.B0100, errcode.WithMsg("脚本引擎未初始化"))
		}
		res, sErr := s.scriptEng.Execute(ctx, sqlText, values)
		if sErr != nil {
			return nil, sErr
		}
		return res.QueryResult.Columns, nil
	}

	if ds.Type == entity.DSHTTP {
		return driver.AnalyzeHTTPColumns(ctx, ds, pwd, sqlText, declared, values)
	}

	cleaned, err := driver.Guard(sqlText)
	if err != nil {
		return nil, err
	}
	bound, args, err := driver.BindParams(cleaned, declared, values)
	if err != nil {
		return nil, err
	}
	cols, err := s.dsSvc.mgr.AnalyzeColumns(ctx, ds, pwd, bound, args)
	if err != nil {
		return nil, err
	}
	return cols, nil
}

// inferFields 保存时的尽力推断：显式给定优先；未给定则默认值试跑；失败返回 nil（调用方兜底）。
func (s *DatasetService) inferFields(ctx context.Context, req DatasetReq, declared []driver.DatasetParam) []driver.Column {
	if len(req.Fields) > 0 {
		return req.Fields
	}
	defaults := map[string]any{}
	for _, p := range declared {
		if p.DefaultValue != "" {
			defaults[p.Name] = p.DefaultValue
		}
	}
	cols, err := s.analyze(ctx, req.DataSourceID, req.SQLText, declared, defaults)
	if err != nil {
		return nil
	}
	return cols
}

func (s *DatasetService) validate(req *DatasetReq) error {
	req.Name = trimAll(req.Name)
	if req.Name == "" || len(req.Name) > 64 {
		return errcode.New(errcode.A0100, errcode.WithMsg("数据集名称必填且不超过 64 字符"))
	}
	if req.DataSourceID == 0 {
		return errcode.New(errcode.A0100, errcode.WithMsg("必须选择数据源 datasourceId"))
	}

	ds, err := s.dsRepo.Get(context.Background(), req.DataSourceID)
	if err != nil {
		return errcode.New(errcode.A0100, errcode.WithMsg("数据源不存在"))
	}

	if ds.Type == entity.DSScript {
		req.SQLText = strings.TrimSpace(req.SQLText)
		if req.SQLText == "" {
			return errcode.New(errcode.A0100, errcode.WithMsg("脚本内容不能为空"))
		}
	} else if ds.Type == entity.DSHTTP {
		req.SQLText = strings.TrimSpace(req.SQLText)
		if req.SQLText == "" {
			req.SQLText = "/"
		}
	} else {
		cleaned, err := driver.Guard(req.SQLText)
		if err != nil {
			return err
		}
		req.SQLText = cleaned
	}

	for _, p := range req.Params {
		if trimAll(p.Name) == "" {
			return errcode.New(errcode.A0100, errcode.WithMsg("参数 name 不能为空"))
		}
	}
	return nil
}

type dsBrief struct {
	name   string
	dsType string
}

func (s *DatasetService) dataSourceBrief(ctx context.Context, id uint) (string, string) {
	ds, err := s.dsRepo.Get(ctx, id)
	if err != nil {
		return "", ""
	}
	return ds.Name, ds.Type
}

func (s *DatasetService) dataSourceBriefs(ctx context.Context, ids []uint) map[uint]dsBrief {
	out := map[uint]dsBrief{}
	list, err := s.dsRepo.ListByIDs(ctx, ids)
	if err != nil {
		return out
	}
	for _, ds := range list {
		out[ds.ID] = dsBrief{name: ds.Name, dsType: ds.Type}
	}
	return out
}

func toDatasetResp(d *entity.BiDataSet, dsName, dsType string) *DatasetResp {
	return &DatasetResp{
		ID: d.ID, Name: d.Name, DataSourceID: d.DataSourceID,
		DataSourceName: dsName, DataSourceType: dsType,
		SQLText: d.SQLText,
		Params:  nonNilParams(driver.ParseParams(d.ParamsJSON)),
		Fields:  nonNilColumns(parseColumns(d.FieldsJSON)),
		Status:  d.Status, Remark: d.Remark, CreatorID: d.CreatorID,
		CreatedAt: d.CreatedAt, UpdatedAt: d.UpdatedAt,
	}
}

func marshalDatasetJSONs(params []driver.DatasetParam, fields []driver.Column) (types.JSONRaw, types.JSONRaw, error) {
	pj, err := json.Marshal(nonNilParams(params))
	if err != nil {
		return nil, nil, dbErr(err)
	}
	fj, err := json.Marshal(nonNilColumns(fields))
	if err != nil {
		return nil, nil, dbErr(err)
	}
	return types.JSONRaw(pj), types.JSONRaw(fj), nil
}

func parseColumns(raw types.JSONRaw) []driver.Column {
	if raw.IsEmpty() {
		return nil
	}
	var cols []driver.Column
	if err := json.Unmarshal(raw, &cols); err != nil {
		return nil
	}
	return cols
}

func nonNilParams(p []driver.DatasetParam) []driver.DatasetParam {
	if p == nil {
		return []driver.DatasetParam{}
	}
	return p
}

func nonNilColumns(c []driver.Column) []driver.Column {
	if c == nil {
		return []driver.Column{}
	}
	return c
}

func trimAll(s string) string { return strings.TrimSpace(s) }
