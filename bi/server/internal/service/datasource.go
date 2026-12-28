// Package service 承载业务规则：只 import context 与内部包，不 import gin（DOC-02 §2.1）。
package service

import (
	"context"
	"errors"
	"sort"
	"strings"
	"time"

	"gorm.io/gorm"

	"bi/internal/bizcode"
	"bi/internal/config"
	"bi/internal/driver"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"kama/backend/pkg/cryptox"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
	"kama/backend/pkg/quota"
)

// DataSourceReq 是数据源新增/修改/测试的统一入参（DOC-04 §3.5）。
// Password 为空或等于掩码 ****** 表示"不修改已存口令"；Status 缺省视为启用。
type DataSourceReq struct {
	ID           *uint  `json:"id,omitempty"`
	Name         string `json:"name"`
	Type         string `json:"type"`
	Host         string `json:"host"`
	Port         int    `json:"port"`
	Username     string `json:"username"`
	Password     string `json:"password"`
	DatabaseName string `json:"databaseName"`
	SchemaName   string `json:"schemaName"`
	FilePath     string `json:"filePath"`
	ExtraParams  string `json:"extraParams"`
	Status       *int   `json:"status,omitempty"`
	Remark       string `json:"remark"`
}

// DataSourceResp 是数据源出参：password 恒为掩码，绝不回密文或明文（DOC-04 §3.5）。
type DataSourceResp struct {
	ID           uint      `json:"id"`
	Name         string    `json:"name"`
	Type         string    `json:"type"`
	Host         string    `json:"host"`
	Port         int       `json:"port"`
	Username     string    `json:"username"`
	Password     string    `json:"password"`
	DatabaseName string    `json:"databaseName"`
	SchemaName   string    `json:"schemaName"`
	FilePath     string    `json:"filePath"`
	ExtraParams  string    `json:"extraParams"`
	Status       int       `json:"status"`
	Remark       string    `json:"remark"`
	DatasetCount int64     `json:"datasetCount"`
	CreatorID    uint      `json:"creatorId"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt"`
}

// DataSourceQuery 是列表过滤条件（handler 由 query 参数装配）。
type DataSourceQuery struct {
	Keyword string
	Type    string
	Status  *int
	Page    pagex.Page
}

// TestResult 是连接测试出参（DOC-04 §3.5）：失败也走 200 + success=false。
type TestResult struct {
	Success    bool   `json:"success"`
	ElapsedMs  int64  `json:"elapsedMs"`
	ServerInfo string `json:"serverInfo"`
	Reason     string `json:"reason"`
}

// DataSourceOption 是下拉出参（id/name/type）。
type DataSourceOption struct {
	ID   uint   `json:"id"`
	Name string `json:"name"`
	Type string `json:"type"`
}

type DataSourceService struct {
	repo  *repository.DataSourceRepo
	aead  *cryptox.Aead
	mgr   *driver.Manager
	cfg   *config.Config
	audit AuditLogger
}

func NewDataSourceService(repo *repository.DataSourceRepo, aead *cryptox.Aead, mgr *driver.Manager, cfg *config.Config, audit ...AuditLogger) *DataSourceService {
	s := &DataSourceService{repo: repo, aead: aead, mgr: mgr, cfg: cfg}
	if len(audit) > 0 {
		s.audit = audit[0]
	}
	return s
}

// Create 新增数据源：口令 Encrypt 后存 PasswordCipher；status=0 时创建后必须补一次
// 显式列更新（default:1 的 GORM 坑，DOC-02 §3.1）。
func (s *DataSourceService) Create(ctx context.Context, uid uint, req DataSourceReq) (*DataSourceResp, error) {
	if err := normalizeAndValidateDS(&req); err != nil {
		return nil, err
	}
	if req.Type == entity.DSHTTP {
		if err := requireFeature(ctx, featureHTTPDatasource, "HTTP 数据源"); err != nil {
			return nil, err
		}
	}
	if n, err := s.repo.CountByName(ctx, req.Name, 0); err != nil {
		return nil, dbErr(err)
	} else if n > 0 {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("数据源名称已存在: "+req.Name))
	}

	cipher, err := s.aead.Encrypt(strings.TrimSpace(req.Password))
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithCause(err))
	}
	wantStatus := statusOf(req.Status)
	ds := &entity.BiDataSource{
		Name: req.Name, Type: req.Type, Host: req.Host, Port: req.Port,
		Username: req.Username, PasswordCipher: cipher,
		DatabaseName: req.DatabaseName, SchemaName: req.SchemaName,
		FilePath: req.FilePath, ExtraParams: req.ExtraParams,
		Status: wantStatus, Remark: req.Remark, CreatorID: uid,
	}
	if err := s.repo.Create(ctx, ds); err != nil {
		return nil, dbErr(err)
	}
	if wantStatus == entity.StatusDisabled {
		if err := s.repo.SetStatus(ctx, ds.ID, entity.StatusDisabled); err != nil {
			return nil, dbErr(err)
		}
	}
	// status 带 default:1：GORM 在零值不落列后会把它回填成 1，
	// 这里按请求校正内存值，否则"创建即禁用"的响应会谎报 status=1。
	ds.Status = wantStatus
	auditWrite(ctx, s.audit, ActDatasourceCreate, "创建数据源 id=%d name=%s type=%s", ds.ID, ds.Name, ds.Type)
	return s.toResp(ctx, ds, 0)
}

// Update 修改数据源：password 为空或 ****** 沿用旧密文；任何更新后关闭池化连接。
func (s *DataSourceService) Update(ctx context.Context, id uint, req DataSourceReq) (*DataSourceResp, error) {
	existing, err := s.GetEntity(ctx, id)
	if err != nil {
		return nil, err
	}
	req.ID = &id
	if err := normalizeAndValidateDS(&req); err != nil {
		return nil, err
	}
	if req.Type == entity.DSHTTP {
		if err := requireFeature(ctx, featureHTTPDatasource, "HTTP 数据源"); err != nil {
			return nil, err
		}
	}
	if n, err := s.repo.CountByName(ctx, req.Name, id); err != nil {
		return nil, dbErr(err)
	} else if n > 0 {
		return nil, errcode.New(errcode.A0100, errcode.WithMsg("数据源名称已存在: "+req.Name))
	}

	cipher := existing.PasswordCipher
	if p := strings.TrimSpace(req.Password); p != "" && p != driver.MaskPassword {
		if cipher, err = s.aead.Encrypt(p); err != nil {
			return nil, errcode.New(errcode.B0100, errcode.WithCause(err))
		}
	}
	ds := *existing
	ds.Name, ds.Type, ds.Host, ds.Port = req.Name, req.Type, req.Host, req.Port
	ds.Username, ds.PasswordCipher = req.Username, cipher
	ds.DatabaseName, ds.SchemaName, ds.FilePath, ds.ExtraParams = req.DatabaseName, req.SchemaName, req.FilePath, req.ExtraParams
	ds.Status, ds.Remark = statusOf(req.Status), req.Remark
	if err := s.repo.Update(ctx, &ds); err != nil {
		return nil, dbErr(err)
	}
	s.mgr.Close(id) // 签名机制会兜底重建，这里显式关闭让旧连接立即释放
	auditWrite(ctx, s.audit, ActDatasourceUpdate, "更新数据源 id=%d name=%s type=%s", ds.ID, ds.Name, ds.Type)
	return s.detail(ctx, ds.ID)
}

// GetEntity 取原始实体（找不到 → B0501）。
func (s *DataSourceService) GetEntity(ctx context.Context, id uint) (*entity.BiDataSource, error) {
	ds, err := s.repo.Get(ctx, id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errcode.New(bizcode.B0501)
		}
		return nil, dbErr(err)
	}
	return ds, nil
}

// Plain 返回实体 + 解密后的口令。仅限数据域内部（dataset/query 取数）使用，严禁外泄出参。
func (s *DataSourceService) Plain(ctx context.Context, id uint) (*entity.BiDataSource, string, error) {
	ds, err := s.GetEntity(ctx, id)
	if err != nil {
		return nil, "", err
	}
	if ds.Status != entity.StatusEnabled {
		return nil, "", errcode.New(bizcode.B0502)
	}
	pwd, err := s.aead.Decrypt(ds.PasswordCipher)
	if err != nil {
		return nil, "", errcode.New(errcode.B0100, errcode.WithMsg("数据源口令解密失败"), errcode.WithCause(err))
	}
	return ds, pwd, nil
}

// Get 详情（脱敏 + datasetCount）。
func (s *DataSourceService) Get(ctx context.Context, id uint) (*DataSourceResp, error) {
	ds, err := s.GetEntity(ctx, id)
	if err != nil {
		return nil, err
	}
	n, err := s.repo.CountDatasetsByDataSource(ctx, id)
	if err != nil {
		return nil, dbErr(err)
	}
	return s.toResp(ctx, ds, n)
}

func (s *DataSourceService) detail(ctx context.Context, id uint) (*DataSourceResp, error) {
	return s.Get(ctx, id)
}

// Page 列表（批量补 datasetCount，不做 N+1）。
func (s *DataSourceService) Page(ctx context.Context, q DataSourceQuery) (*pagex.PageResult[DataSourceResp], error) {
	q.Page.Normalize()
	list, total, err := s.repo.List(ctx, repository.DataSourceFilter{
		Keyword: q.Keyword, Type: q.Type, Status: q.Status, Page: q.Page,
	})
	if err != nil {
		return nil, dbErr(err)
	}
	ids := make([]uint, 0, len(list))
	for i := range list {
		ids = append(ids, list[i].ID)
	}
	counts, err := s.repo.CountDatasetsByIDs(ctx, ids)
	if err != nil {
		return nil, dbErr(err)
	}
	out := make([]DataSourceResp, 0, len(list))
	for i := range list {
		resp, err := s.toResp(ctx, &list[i], counts[list[i].ID])
		if err != nil {
			return nil, err
		}
		out = append(out, *resp)
	}
	result := pagex.NewPageResult(out, total, q.Page)
	// 超出授权数量的部分不对外展示
	quota.ClipPage(ctx, quotaKeyDatasource, &result, q.Page)
	return &result, nil
}

// Options 下拉。
func (s *DataSourceService) Options(ctx context.Context) ([]DataSourceOption, error) {
	list, err := s.repo.Options(ctx)
	if err != nil {
		return nil, dbErr(err)
	}
	out := make([]DataSourceOption, 0, len(list))
	for _, ds := range list {
		out = append(out, DataSourceOption{ID: ds.ID, Name: ds.Name, Type: ds.Type})
	}
	return out, nil
}

// SetStatus 启停；停用后关闭连接池条目。
func (s *DataSourceService) SetStatus(ctx context.Context, id uint, status int) error {
	if status != entity.StatusEnabled && status != entity.StatusDisabled {
		return errcode.New(errcode.A0100, errcode.WithMsg("status 只能为 0 或 1"))
	}
	if _, err := s.GetEntity(ctx, id); err != nil {
		return err
	}
	if err := s.repo.SetStatus(ctx, id, status); err != nil {
		return dbErr(err)
	}
	s.mgr.Close(id)
	auditWrite(ctx, s.audit, ActDatasourceStatus, "启停数据源 id=%d status=%d", id, status)
	return nil
}

// Delete 删除（软删）；被数据集引用 → B0503 + data.refCount（DOC-04 §1.3）。
func (s *DataSourceService) Delete(ctx context.Context, id uint) error {
	if _, err := s.GetEntity(ctx, id); err != nil {
		return err
	}
	n, err := s.repo.CountDatasetsByDataSource(ctx, id)
	if err != nil {
		return dbErr(err)
	}
	if n > 0 {
		return errcode.New(bizcode.B0503, errcode.WithData(map[string]any{"refCount": n}))
	}
	if err := s.repo.Delete(ctx, id); err != nil {
		return dbErr(err)
	}
	s.mgr.Close(id)
	auditWrite(ctx, s.audit, ActDatasourceDelete, "删除数据源 id=%d", id)
	return nil
}

// Test 连接测试："已存 id"（req.ID 非空且口令为掩码时复用库中配置与密文）与
// "未存表单"共用此入口；连接失败不抛错，而是 200 + success=false（DOC-04 §8）。
func (s *DataSourceService) Test(ctx context.Context, req DataSourceReq) (*TestResult, error) {
	ds := &entity.BiDataSource{}
	plain := ""

	if req.ID != nil && *req.ID > 0 {
		existing, err := s.GetEntity(ctx, *req.ID)
		if err != nil {
			return nil, err
		}
		merged := mergeTestReq(existing, req)
		if err := normalizeAndValidateDS(&merged); err != nil {
			return nil, err
		}
		ds = &entity.BiDataSource{}
		*ds = *existing
		ds.Name, ds.Type, ds.Host, ds.Port = merged.Name, merged.Type, merged.Host, merged.Port
		ds.Username, ds.DatabaseName, ds.SchemaName = merged.Username, merged.DatabaseName, merged.SchemaName
		ds.FilePath, ds.ExtraParams = merged.FilePath, merged.ExtraParams
		ds.ID = 0 // 临时连接，不参与池化
		if p := strings.TrimSpace(req.Password); p == "" || p == driver.MaskPassword {
			var derr error
			plain, derr = s.aead.Decrypt(existing.PasswordCipher)
			if derr != nil {
				return nil, errcode.New(errcode.B0100, errcode.WithMsg("数据源口令解密失败"), errcode.WithCause(derr))
			}
		} else {
			plain = p
		}
	} else {
		if err := normalizeAndValidateDS(&req); err != nil {
			return nil, err
		}
		ds = &entity.BiDataSource{
			Type: req.Type, Host: req.Host, Port: req.Port, Username: req.Username,
			DatabaseName: req.DatabaseName, SchemaName: req.SchemaName,
			FilePath: req.FilePath, ExtraParams: req.ExtraParams,
		}
		plain = strings.TrimSpace(req.Password)
	}

	ms, info, err := s.mgr.TestConnection(ctx, ds, plain)
	if err != nil {
		var e *errcode.BizError
		reason := bizcode.B0500.Msg
		if errors.As(err, &e) {
			reason = e.Msg
		}
		return &TestResult{Success: false, ElapsedMs: ms, Reason: reason}, nil
	}
	return &TestResult{Success: true, ElapsedMs: ms, ServerInfo: info}, nil
}

// Tables 列库表：仅已保存且启用的数据源可列（走池化连接，只读查询）。
func (s *DataSourceService) Tables(ctx context.Context, id uint) ([]driver.TableInfo, error) {
	ds, plain, err := s.Plain(ctx, id)
	if err != nil {
		return nil, err
	}
	tables, err := s.mgr.Tables(ctx, ds, plain)
	if err != nil {
		return nil, err
	}
	sort.Slice(tables, func(i, j int) bool { return tables[i].Name < tables[j].Name })
	return tables, nil
}

// mergeTestReq 用表单里非空的字段覆盖已存记录，实现"部分改动也能测"。
func mergeTestReq(existing *entity.BiDataSource, req DataSourceReq) DataSourceReq {
	out := DataSourceReq{
		Name: existing.Name, Type: existing.Type, Host: existing.Host, Port: existing.Port,
		Username: existing.Username, DatabaseName: existing.DatabaseName,
		SchemaName: existing.SchemaName, FilePath: existing.FilePath,
		ExtraParams: existing.ExtraParams, Remark: existing.Remark,
	}
	if req.Name != "" {
		out.Name = req.Name
	}
	if req.Type != "" {
		out.Type = req.Type
	}
	if req.Host != "" {
		out.Host = req.Host
	}
	if req.Port != 0 {
		out.Port = req.Port
	}
	if req.Username != "" {
		out.Username = req.Username
	}
	if req.DatabaseName != "" {
		out.DatabaseName = req.DatabaseName
	}
	if req.SchemaName != "" {
		out.SchemaName = req.SchemaName
	}
	if req.FilePath != "" {
		out.FilePath = req.FilePath
	}
	if req.ExtraParams != "" {
		out.ExtraParams = req.ExtraParams
	}
	return out
}

func (s *DataSourceService) toResp(ctx context.Context, ds *entity.BiDataSource, datasetCount int64) (*DataSourceResp, error) {
	return &DataSourceResp{
		ID: ds.ID, Name: ds.Name, Type: ds.Type, Host: ds.Host, Port: ds.Port,
		Username: ds.Username, Password: driver.MaskPassword,
		DatabaseName: ds.DatabaseName, SchemaName: ds.SchemaName,
		FilePath: ds.FilePath, ExtraParams: ds.ExtraParams,
		Status: ds.Status, Remark: ds.Remark, DatasetCount: datasetCount,
		CreatorID: ds.CreatorID, CreatedAt: ds.CreatedAt, UpdatedAt: ds.UpdatedAt,
	}, nil
}

// normalizeAndValidateDS 类型白名单 + 必填字段矩阵（DOC-04 §3.5 表）。
func normalizeAndValidateDS(req *DataSourceReq) error {
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len(req.Name) > 64 {
		return errcode.New(errcode.A0100, errcode.WithMsg("数据源名称必填且不超过 64 字符"))
	}
	req.Type = strings.ToLower(strings.TrimSpace(req.Type))
	switch req.Type {
	case entity.DSMySQL, entity.DSPostgres, entity.DSSQLServer:
		if strings.TrimSpace(req.Host) == "" {
			return errcode.New(errcode.A0100, errcode.WithMsg(req.Type+" 数据源必须提供 host"))
		}
		if req.Port < 0 || req.Port > 65535 {
			return errcode.New(errcode.A0100, errcode.WithMsg("端口必须在 1-65535"))
		}
		if strings.TrimSpace(req.Username) == "" {
			return errcode.New(errcode.A0100, errcode.WithMsg(req.Type+" 数据源必须提供 username"))
		}
		if strings.TrimSpace(req.DatabaseName) == "" {
			return errcode.New(errcode.A0100, errcode.WithMsg(req.Type+" 数据源必须提供 databaseName"))
		}
	case entity.DSSqlite:
		if strings.TrimSpace(req.FilePath) == "" {
			return errcode.New(errcode.A0100, errcode.WithMsg("sqlite 数据源必须提供 filePath"))
		}
	case entity.DSHTTP:
		if strings.TrimSpace(req.Host) == "" {
			return errcode.New(errcode.A0100, errcode.WithMsg("http 数据源必须提供 Base URL (host)"))
		}
	default:
		return errcode.New(errcode.A0100, errcode.WithMsg("不支持的数据源类型: "+req.Type))
	}
	if len(req.ExtraParams) > 512 {
		return errcode.New(errcode.A0100, errcode.WithMsg("extraParams 不能超过 512 字符"))
	}
	return nil
}

func statusOf(p *int) int {
	if p == nil {
		return entity.StatusEnabled
	}
	if *p == entity.StatusDisabled {
		return entity.StatusDisabled
	}
	return entity.StatusEnabled
}

// dbErr 把未知数据库错误收敛为 B0100，避免向响应泄漏 SQL 细节。
func dbErr(err error) *errcode.BizError {
	if err == nil {
		return nil
	}
	var e *errcode.BizError
	if errors.As(err, &e) {
		return e
	}
	return errcode.New(errcode.B0100, errcode.WithCause(err))
}
