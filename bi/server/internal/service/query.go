package service

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"gorm.io/gorm"

	"bi/internal/bizcode"
	"bi/internal/config"
	"bi/internal/driver"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/script"
	"kama/backend/pkg/cryptox"
	"kama/backend/pkg/errcode"
)

// QueryReq 是单组件取数入参（DOC-04 §4.1）。
type QueryReq struct {
	Params   map[string]any `json:"params"`
	Limit    int            `json:"limit"`
	OrderBy  string         `json:"orderBy"`
	OrderDir string         `json:"orderDir"`
}

// BatchItem 是批量取数的子查询；Key 为空时按下标兜底（DOC-04 §4.3）。
type BatchItem struct {
	Key      string         `json:"key"`
	Dataset  uint           `json:"datasetId"`
	Params   map[string]any `json:"params"`
	Limit    int            `json:"limit"`
	OrderBy  string         `json:"orderBy"`
	OrderDir string         `json:"orderDir"`
}

// BatchReq 是批量取数请求体。
type BatchReq struct {
	Queries []BatchItem `json:"queries"`
}

// QueryService 是取数编排：数据集/数据源状态校验 → Guard → BindParams → 行数上限 →
// Manager.Query → 可选 TTL 缓存；批量按 datasetId+params 去重。
type QueryService struct {
	dsRepo      *repository.DataSourceRepo
	datasetRepo *repository.DatasetRepo
	aead        *cryptox.Aead
	mgr         *driver.Manager
	cfg         *config.Config
	cache       *ttlCache
	scriptEng   *script.Engine
}

func NewQueryService(dsRepo *repository.DataSourceRepo, datasetRepo *repository.DatasetRepo,
	aead *cryptox.Aead, mgr *driver.Manager, cfg *config.Config, scriptEng *script.Engine) *QueryService {
	s := &QueryService{
		dsRepo: dsRepo, datasetRepo: datasetRepo, aead: aead,
		mgr: mgr, cfg: cfg, scriptEng: scriptEng,
	}
	// 脚本 db.query 能力挂接：委托本服务只读直查链路（Guard / BindParams / 行数上限全生效）。
	// DI 单例引擎上只装配一次；engine 为 nil 时脚本内调用会得到"未启用"提示。
	if scriptEng != nil {
		scriptEng.SetDBQuery(s.QueryDataSourceRaw)
	}
	if ttl := time.Duration(cfg.Query.CacheTTLSec) * time.Second; ttl > 0 {
		s.cache = newTTLCache(ttl)
	}
	return s
}

// QueryDataset 取数主链路。错误码：A0400 数据集不存在 / B0501、B0502 数据源 /
// B0510、B0511 SQL / B0512 缺参 / B0513 超时 / B0514 执行失败。
func (s *QueryService) QueryDataset(ctx context.Context, datasetID uint, req QueryReq) (*driver.QueryResult, error) {
	// 先 resolve 再查缓存：功能键判定（script/http）必须在缓存命中前执行，
	// 否则授权降级后缓存结果仍会被端出。投放通道无授权上下文，判定自动放行。
	d, ds, err := s.resolve(ctx, datasetID)
	if err != nil {
		return nil, err
	}
	if err := checkDatasetFeature(ctx, ds.Type); err != nil {
		return nil, err
	}

	// 投放受限上下文（P1-4）不读写缓存：登录态查得的 script/http 结果
	// 不得串入投放通道绕过目标收紧，反之亦然。
	_, publishScoped := PublishDataSourceScopeFrom(ctx)

	key := s.cacheKey(datasetID, req)
	if s.cache != nil && !publishScoped {
		if hit, ok := s.cache.Load(key); ok {
			out := *hit
			out.FromCache = true
			return &out, nil
		}
	}

	if ds.Type == entity.DSScript {
		if s.scriptEng == nil {
			return nil, errcode.New(errcode.B0100, errcode.WithMsg("脚本引擎未初始化"))
		}
		sRes, sErr := s.scriptEng.Execute(ctx, d.SQLText, req.Params)
		if sErr != nil {
			return nil, sErr
		}
		res := sRes.QueryResult
		res.DatasetID = int64(datasetID)
		res.RefreshedAt = time.Now().UTC()
		if s.cache != nil && !publishScoped {
			s.cache.Store(key, res)
		}
		return res, nil
	}

	if ds.Type == entity.DSHTTP {
		pwd, pErr := s.plainPassword(ds)
		if pErr != nil {
			return nil, pErr
		}
		declared := driver.ParseParams(d.ParamsJSON)
		executeHTTP := driver.ExecuteHTTPRequest
		if publishScoped {
			executeHTTP = driver.ExecuteHTTPRequestPublish
		}
		res, hErr := executeHTTP(ctx, ds, pwd, d.SQLText, declared, req.Params)
		if hErr != nil {
			return nil, hErr
		}
		res.DatasetID = int64(datasetID)
		res.RefreshedAt = time.Now().UTC()
		if s.cache != nil && !publishScoped {
			s.cache.Store(key, res)
		}
		return res, nil
	}

	pwd, boundSQL, args, limit, err := s.prepare(d, ds, req)
	if err != nil {
		return nil, err
	}

	res, err := s.mgr.Query(ctx, ds, pwd, boundSQL, args, limit)
	if err != nil {
		return nil, err
	}
	res.DatasetID = int64(datasetID)
	res.RefreshedAt = time.Now().UTC()
	if s.cache != nil && !publishScoped {
		s.cache.Store(key, res)
	}
	return res, nil
}

// QueryBatch 批量取数（DOC-04 §4.3）：同一 datasetId+params+limit+排序 只执行一次；
// 单子查询失败不影响其他，失败项值为 {"error": {"code","message"}}。
func (s *QueryService) QueryBatch(ctx context.Context, items []BatchItem) map[string]any {
	return s.queryBatch(ctx, items, nil)
}

// QueryBatchScoped 是 QueryBatch 的白名单受限版本，供免登录投放通道调用（DOC-04 §3.19 #100）：
// allowed 非 nil 时，datasetId 不在集合内的子查询一律不执行，该项降级为 B0542 的 error 占位，
// 同批其它项照常返回。allowed 只允许由服务端按大屏组件现场推导，绝不接受前端传入。
func (s *QueryService) QueryBatchScoped(ctx context.Context, items []BatchItem, allowed map[uint]struct{}) map[string]any {
	// nil 一律降级成「空白名单」（全拒），不沿用内部 queryBatch 的「nil = 不限制」语义：
	// 免登录通道一旦漏传白名单，必须是失败关闭（fail-closed），
	// 绝不能退化成「可查任意数据集」。
	if allowed == nil {
		allowed = map[uint]struct{}{}
	}
	// P1-4 投放目标收紧：白名单不止 datasetId，script 数据集的 db.query
	// 目标限于「引用数据集所属数据源」，http/script 的 http 目标走 SSRF 守卫。
	// 数据集查不到/已删时不贡献数据源（失败关闭，不放宽）。
	allowedDS := make(map[uint]struct{}, len(allowed))
	for datasetID := range allowed {
		if d, err := s.datasetRepo.Get(ctx, datasetID); err == nil && d != nil {
			allowedDS[d.DataSourceID] = struct{}{}
		}
	}
	ctx = WithPublishDataSourceScope(ctx, allowedDS)
	ctx = script.WithPublishGuard(ctx)
	return s.queryBatch(ctx, items, allowed)
}

func (s *QueryService) queryBatch(ctx context.Context, items []BatchItem, allowed map[uint]struct{}) map[string]any {
	type slot struct {
		res  *driver.QueryResult
		fail map[string]any
	}
	denied := make(map[uint]map[string]any)
	results := make(map[string]any, len(items))
	done := make(map[string]slot, len(items))

	for idx, it := range items {
		key := strings.TrimSpace(it.Key)
		if key == "" {
			key = "q" + strconv.Itoa(idx)
		}
		if allowed != nil {
			if _, ok := allowed[it.Dataset]; !ok {
				fail, seen := denied[it.Dataset]
				if !seen {
					fail = failPayload(errDatasetNotReferenced())
					denied[it.Dataset] = fail
				}
				results[key] = fail
				continue
			}
		}
		req := QueryReq{Params: it.Params, Limit: it.Limit, OrderBy: it.OrderBy, OrderDir: it.OrderDir}
		mk := s.cacheKey(it.Dataset, req)
		if sl, ok := done[mk]; ok {
			if sl.res != nil {
				results[key] = sl.res
			} else {
				results[key] = sl.fail
			}
			continue
		}
		res, err := s.QueryDataset(ctx, it.Dataset, req)
		if err != nil {
			fail := failPayload(err)
			results[key] = fail
			done[mk] = slot{fail: fail}
			continue
		}
		results[key] = res
		done[mk] = slot{res: res}
	}
	return results
}

// Preview 数据预览：limit 由调用方给（如 50），仍受 maxRows 硬上限约束。
func (s *QueryService) Preview(ctx context.Context, datasetID uint, params map[string]any, limit int) (*driver.QueryResult, error) {
	return s.QueryDataset(ctx, datasetID, QueryReq{Params: params, Limit: limit})
}

// QueryDataSourceRaw 供脚本引擎 db.query(dsId, sql, params) 调用：在数据库类型数据源上
// 执行一条只读参数化查询。仅放行 mysql/postgres/sqlserver/sqlite（script/http 拒绝，
// 同时天然阻断脚本间递归取数）；Guard → BindParams → EffectiveLimit 全链路生效。
func (s *QueryService) QueryDataSourceRaw(ctx context.Context, dsID uint, sqlText string, values map[string]any) (*driver.QueryResult, error) {
	// P1-4：投放上下文先判数据源白名单（不查库、不泄露数据源存在性）。
	if allowedDS, scoped := PublishDataSourceScopeFrom(ctx); scoped {
		if _, ok := allowedDS[dsID]; !ok {
			return nil, errcode.New(bizcode.B0544,
				errcode.WithMsg("db.query: 目标数据源未被该大屏引用，投放上下文禁止访问"))
		}
	}
	ds, err := s.dsRepo.Get(ctx, dsID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errcode.New(bizcode.B0501, errcode.WithMsg("db.query: 数据源不存在"))
		}
		return nil, dbErr(err)
	}
	if ds.Status != entity.StatusEnabled {
		return nil, errcode.New(bizcode.B0502, errcode.WithMsg("db.query: 数据源已禁用"))
	}
	switch ds.Type {
	case entity.DSScript, entity.DSHTTP:
		return nil, errcode.New(errcode.A0100,
			errcode.WithMsg("db.query: 仅允许查询数据库类型数据源（mysql/postgres/sqlserver/sqlite）"))
	}

	cleaned, err := driver.Guard(sqlText)
	if err != nil {
		return nil, err
	}
	bound, args, err := driver.BindParams(cleaned, nil, values)
	if err != nil {
		return nil, err
	}
	pwd, err := s.plainPassword(ds)
	if err != nil {
		return nil, err
	}
	return s.mgr.Query(ctx, ds, pwd, bound, args, s.mgr.EffectiveLimit(0))
}

// resolve 校验数据集与数据源的存在性和启用状态。
func (s *QueryService) resolve(ctx context.Context, datasetID uint) (*entity.BiDataSet, *entity.BiDataSource, error) {
	d, err := s.datasetRepo.Get(ctx, datasetID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil, errcode.New(errcode.A0400, errcode.WithMsg("数据集不存在"))
		}
		return nil, nil, dbErr(err)
	}
	if d.Status != entity.StatusEnabled {
		return nil, nil, errcode.New(bizcode.B0502, errcode.WithMsg("数据集已禁用"))
	}
	ds, err := s.dsRepo.Get(ctx, d.DataSourceID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil, errcode.New(bizcode.B0501, errcode.WithMsg("数据集引用的数据源不存在"))
		}
		return nil, nil, dbErr(err)
	}
	if ds.Status != entity.StatusEnabled {
		return nil, nil, errcode.New(bizcode.B0502)
	}
	return d, ds, nil
}

// prepare 执行 Guard → BindParams → 行数上限 → 可选 ORDER BY 包装，并解密口令。
// 返回值 boundSQL 里只剩 ? 占位符，所有参数值都通过 args 走驱动绑定。
func (s *QueryService) prepare(d *entity.BiDataSet, ds *entity.BiDataSource, req QueryReq) (pwd, boundSQL string, args []any, limit int, err error) {
	if _, gerr := driver.Guard(d.SQLText); gerr != nil {
		return "", "", nil, 0, gerr
	}
	declared := driver.ParseParams(d.ParamsJSON)
	bound, boundArgs, berr := driver.BindParams(d.SQLText, declared, req.Params)
	if berr != nil {
		return "", "", nil, 0, berr
	}
	limit = s.mgr.EffectiveLimit(req.Limit)

	if orderBy := strings.TrimSpace(req.OrderBy); orderBy != "" {
		allowed := fieldNames(d)
		if !slices.Contains(allowed, orderBy) {
			return "", "", nil, 0, errcode.New(errcode.A0100,
				errcode.WithMsg("排序字段不在数据集列中: "+orderBy))
		}
		dir := "ASC"
		switch strings.ToLower(strings.TrimSpace(req.OrderDir)) {
		case "", "asc":
		case "desc":
			dir = "DESC"
		default:
			return "", "", nil, 0, errcode.New(errcode.A0100, errcode.WithMsg("orderDir 只能为 asc|desc"))
		}
		quoted, qErr := driver.Quote(ds.Type, orderBy)
		if qErr != nil {
			return "", "", nil, 0, qErr
		}
		bound = "SELECT * FROM (" + bound + ") t_bi_sort ORDER BY " + quoted + " " + dir
	}

	pwd, err = s.plainPassword(ds)
	if err != nil {
		return "", "", nil, 0, err
	}
	return pwd, bound, boundArgs, limit, nil
}

func (s *QueryService) plainPassword(ds *entity.BiDataSource) (string, error) {
	pwd, err := s.aead.Decrypt(ds.PasswordCipher)
	if err != nil {
		return "", errcode.New(errcode.B0100, errcode.WithMsg("数据源口令解密失败"), errcode.WithCause(err))
	}
	return pwd, nil
}

// cacheKey 覆盖去重与缓存：params 由 encoding/json 序列化，map 键序天然稳定。
func (s *QueryService) cacheKey(datasetID uint, req QueryReq) string {
	pj, _ := json.Marshal(req.Params)
	return strconv.FormatUint(uint64(datasetID), 10) + "|" + string(pj) + "|" +
		strconv.Itoa(req.Limit) + "|" + strings.ToLower(strings.TrimSpace(req.OrderBy)) + "|" +
		strings.ToLower(strings.TrimSpace(req.OrderDir))
}

// fieldNames 取 fields_json 里的列名集合，作为 order-by 白名单。
func fieldNames(d *entity.BiDataSet) []string {
	if d.FieldsJSON.IsEmpty() {
		return nil
	}
	var cols []driver.Column
	if err := json.Unmarshal(d.FieldsJSON, &cols); err != nil {
		return nil
	}
	out := make([]string, 0, len(cols))
	for _, c := range cols {
		out = append(out, c.Name)
	}
	return out
}

// failPayload 把子查询错误转成 DOC-04 §4.3 的错误占位结构。
func failPayload(err error) map[string]any {
	code, msg := errcode.B0100.Code, errcode.B0100.Msg
	var e *errcode.BizError
	if errors.As(err, &e) {
		code, msg = e.Code.Code, e.Msg
	}
	return map[string]any{"error": map[string]any{"code": code, "message": msg}}
}

// ttlCache 是极简进程内结果缓存；query.cacheTTLSec=0（默认）时整个能力关闭。
type ttlCache struct {
	mu  sync.Mutex
	ttl time.Duration
	m   map[string]ttlEntry
}

type ttlEntry struct {
	exp time.Time
	res *driver.QueryResult
}

func newTTLCache(ttl time.Duration) *ttlCache {
	return &ttlCache{ttl: ttl, m: map[string]ttlEntry{}}
}

func (c *ttlCache) Load(key string) (*driver.QueryResult, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.m[key]
	if !ok {
		return nil, false
	}
	if time.Now().After(e.exp) {
		delete(c.m, key)
		return nil, false
	}
	return e.res, true
}

func (c *ttlCache) Store(key string, res *driver.QueryResult) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.m) > 256 { // 简单防膨胀：命中上限时清掉已过期项，再不行整表重置
		now := time.Now()
		for k, e := range c.m {
			if now.After(e.exp) {
				delete(c.m, k)
			}
		}
		if len(c.m) > 256 {
			c.m = map[string]ttlEntry{}
		}
	}
	c.m[key] = ttlEntry{exp: time.Now().Add(c.ttl), res: res}
}
