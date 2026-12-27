package driver

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/schema"

	"bi/internal/config"
	"bi/internal/model/entity"
)

// errNoID 防护：未落库记录不允许进池（连接测试请走 TestConnection）。
var errNoID = errors.New("driver: 数据源未落库(ID=0)，不参与连接池缓存")

// gormNamingStrategy 与元数据库保持一致：表名不自动复数化（实体自带 TableName）。
var gormNamingStrategy = schema.NamingStrategy{SingularTable: false}

// poolEntry 是一个数据源的池化连接：sig 为配置签名，签名变化即重建（DOC-02 §5.4）。
type poolEntry struct {
	db       *gorm.DB
	sig      string
	lastUsed time.Time
}

// Manager 按数据源记录懒建 gorm 连接并池化缓存，附带空闲回收 janitor。
// 它是全服务唯一持有"外部数据源连接"的对象，进程退出前必须 CloseAll。
type Manager struct {
	mu      sync.Mutex
	entries map[uint]*poolEntry

	cfg           *config.Config
	now           func() time.Time
	janitorEvery  time.Duration
	idleWindowDur time.Duration
	stop          chan struct{}
	stopOnce      sync.Once
}

type Option func(*Manager)

// WithClock 注入时钟，便于测试直接驱动空闲回收（不必真等 30s）。
func WithClock(now func() time.Time) Option {
	return func(m *Manager) { m.now = now }
}

// WithJanitorInterval 覆盖回收巡检周期。
func WithJanitorInterval(d time.Duration) Option {
	return func(m *Manager) { m.janitorEvery = d }
}

func NewManager(cfg *config.Config, opts ...Option) *Manager {
	if cfg == nil {
		cfg = config.Default()
	}
	m := &Manager{
		entries:      map[uint]*poolEntry{},
		cfg:          cfg,
		now:          time.Now,
		janitorEvery: 30 * time.Second,
		stop:         make(chan struct{}),
	}
	if min := cfg.Query.PoolIdleMin; min > 0 {
		m.idleWindowDur = time.Duration(min) * time.Minute
	}
	for _, o := range opts {
		o(m)
	}
	if m.idleWindowDur > 0 {
		go m.janitor()
	}
	return m
}

// Signature 计算数据源配置签名：sha256(type|host|port|user|dbname|filepath|params|cipherVersion)。
// 口令以密文指纹（cipherVersion）参与签名：改口令 → 签名变 → 连接重建，且明文不落任何缓存键。
func Signature(ds *entity.BiDataSource) string {
	if ds == nil {
		return ""
	}
	raw := strings.Join([]string{
		ds.Type, ds.Host, strconv.Itoa(ds.Port), ds.Username,
		ds.DatabaseName, ds.FilePath, ds.ExtraParams, cipherVersion(ds.PasswordCipher),
	}, "|")
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func cipherVersion(cipher string) string {
	if cipher == "" {
		return "-"
	}
	sum := sha256.Sum256([]byte(cipher))
	return hex.EncodeToString(sum[:8])
}

// DB 取（或懒建）某数据源的池化连接。ds 必须是已落库记录（ID > 0）；
// 未保存表单的连接测试走 TestConnection。连接失败返回 B0500。
func (m *Manager) DB(ctx context.Context, ds *entity.BiDataSource, password string) (*gorm.DB, error) {
	if ds == nil || ds.ID == 0 {
		return nil, openError(errNoID, password)
	}
	sig := Signature(ds)

	m.mu.Lock()
	if e, ok := m.entries[ds.ID]; ok {
		if e.sig == sig {
			e.lastUsed = m.now()
			db := e.db
			m.mu.Unlock()
			return db, nil
		}
		_ = closeSQLDB(e.db) // 配置已变：关旧开新，无需等 Invalidate
		delete(m.entries, ds.ID)
	}
	m.mu.Unlock()

	gdb, err := Open(ctx, ds, password)
	if err != nil {
		return nil, err
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if e, ok := m.entries[ds.ID]; ok && e.sig == sig { // 并发下别人已建好
		_ = closeSQLDB(gdb)
		e.lastUsed = m.now()
		return e.db, nil
	}
	m.entries[ds.ID] = &poolEntry{db: gdb, sig: sig, lastUsed: m.now()}
	return gdb, nil
}

// Close 关闭并剔除某数据源的池化连接（更新/删除/停用配置后调用）。
func (m *Manager) Close(id uint) {
	m.mu.Lock()
	e, ok := m.entries[id]
	if ok {
		delete(m.entries, id)
	}
	m.mu.Unlock()
	if ok {
		_ = closeSQLDB(e.db)
	}
}

// Invalidate 是 Close 的语义别名（DOC-02 §5.4 接口名）。
func (m *Manager) Invalidate(id uint) { m.Close(id) }

// CloseAll 停止 janitor 并释放全部池化连接；注册进 di.RegisterShutdown。
func (m *Manager) CloseAll() {
	m.stopOnce.Do(func() { close(m.stop) })
	m.mu.Lock()
	entries := m.entries
	m.entries = map[uint]*poolEntry{}
	m.mu.Unlock()
	for _, e := range entries {
		_ = closeSQLDB(e.db)
	}
}

// Len 返回当前池内连接数，供测试断言。
func (m *Manager) Len() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.entries)
}

func (m *Manager) janitor() {
	t := time.NewTicker(m.janitorEvery)
	defer t.Stop()
	for {
		select {
		case <-m.stop:
			return
		case <-t.C:
			m.collectIdle()
		}
	}
}

// collectIdle 回收空闲超过 query.poolIdleMin 的连接；与 janitor 拆开便于测试直接调用。
func (m *Manager) collectIdle() {
	if m.idleWindowDur <= 0 {
		return
	}
	now := m.now()
	m.mu.Lock()
	var stale []*poolEntry
	for id, e := range m.entries {
		if now.Sub(e.lastUsed) >= m.idleWindowDur {
			stale = append(stale, e)
			delete(m.entries, id)
		}
	}
	m.mu.Unlock()
	for _, e := range stale {
		_ = closeSQLDB(e.db)
	}
}

// TestConnection 用未保存/已保存配置开一条临时连接（不进池）探活并取服务端版本，
// 返回耗时；失败时错误已映射 B0500 且脱敏。
func (m *Manager) TestConnection(ctx context.Context, ds *entity.BiDataSource, password string) (elapsedMs int64, serverInfo string, err error) {
	if ds != nil && ds.Type == entity.DSHTTP {
		ctx2, cancel := m.withTimeout(ctx)
		defer cancel()
		return TestHTTPConnection(ctx2, ds, password)
	}

	t0 := time.Now()
	gdb, err := Open(ctx, ds, password)
	if err != nil {
		return time.Since(t0).Milliseconds(), "", err
	}
	defer func() { _ = closeSQLDB(gdb) }()
	ctx2, cancel := m.withTimeout(ctx)
	defer cancel()
	serverInfo = fetchServerInfo(ctx2, gdb, ds.Type)
	return time.Since(t0).Milliseconds(), serverInfo, nil
}

// Tables 列外部库的表（只读查询，走池化连接）。
func (m *Manager) Tables(ctx context.Context, ds *entity.BiDataSource, password string) ([]TableInfo, error) {
	if ds != nil && ds.Type == entity.DSHTTP {
		return []TableInfo{}, nil
	}

	gdb, err := m.DB(ctx, ds, password)
	if err != nil {
		return nil, err
	}
	ctx2, cancel := m.withTimeout(ctx)
	defer cancel()
	return ListTables(ctx2, gdb, ds)
}

// AnalyzeColumns 以 "SELECT * FROM (sql) t_bi_probe WHERE 1=0" 零行试跑推断字段；
// 个别方言（SQL Server 子查询内 ORDER BY）会拒绝包装，降级为真跑一行只取列。
func (m *Manager) AnalyzeColumns(ctx context.Context, ds *entity.BiDataSource, password, sqlText string, args []any) ([]Column, error) {
	gdb, err := m.DB(ctx, ds, password)
	if err != nil {
		return nil, err
	}
	ctx2, cancel := m.withTimeout(ctx)
	defer cancel()

	probe := "SELECT * FROM (" + sqlText + ") t_bi_probe WHERE 1 = 0"
	if cols, perr := probeColumns(ctx2, gdb, probe, args); perr == nil {
		return cols, nil
	}
	res, err := Execute(ctx2, gdb, sqlText, args, 1)
	if err != nil {
		return nil, err
	}
	return res.Columns, nil
}

func probeColumns(ctx context.Context, gdb *gorm.DB, sqlText string, args []any) ([]Column, error) {
	rows, err := gdb.WithContext(ctx).Raw(sqlText, args...).Rows()
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return resultColumns(rows)
}

// EffectiveLimit 收敛请求行数：默认 min(maxRows, hardMaxRows)，请求值不得超过它（DOC-02 §5.5 规则 7）。
func (m *Manager) EffectiveLimit(req int) int {
	maxRows := m.cfg.Query.MaxRows
	if maxRows <= 0 {
		maxRows = 1000
	}
	hard := m.cfg.Query.HardMaxRows
	if hard > 0 && maxRows > hard {
		maxRows = hard
	}
	if req <= 0 || req > maxRows {
		return maxRows
	}
	return req
}

// QueryTimeout 返回 query.timeoutSec 配置的超时时长（<=0 时不限时）。
func (m *Manager) QueryTimeout() time.Duration {
	if sec := m.cfg.Query.TimeoutSec; sec > 0 {
		return time.Duration(sec) * time.Second
	}
	return 0
}

func (m *Manager) withTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	if to := m.QueryTimeout(); to > 0 {
		return context.WithTimeout(ctx, to)
	}
	return context.WithCancel(ctx)
}

func closeSQLDB(gdb *gorm.DB) error {
	if gdb == nil {
		return nil
	}
	sqlDB, err := gdb.DB()
	if err != nil {
		return err
	}
	return sqlDB.Close()
}
