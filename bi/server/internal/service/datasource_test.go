package service

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"

	"bi/internal/config"
	"bi/internal/driver"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/script"
	"bi/internal/testutil"
	"kama/backend/pkg/cryptox"
	"kama/backend/pkg/errcode"
)

// testDSKey 与 config 默认的 datasourceKey 同值（64 位 hex），仅测试内建 Aead 用。
const testDSKey = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

type dataEnv struct {
	db     *gorm.DB
	dsRepo *repository.DataSourceRepo
	dtRepo *repository.DatasetRepo
	aead   *cryptox.Aead
	mgr    *driver.Manager
	cfg    *config.Config
	dsSvc  *DataSourceService
	qSvc   *QueryService
	dtSvc  *DatasetService
}

func setupData(t *testing.T) *dataEnv {
	t.Helper()
	db := testutil.OpenSQLite(t)
	cfg := config.Default()
	aead, err := cryptox.NewAead(testDSKey)
	if err != nil {
		t.Fatal(err)
	}
	mgr := driver.NewManager(cfg)
	t.Cleanup(mgr.CloseAll)

	eng := script.NewEngine()
	dsRepo := repository.NewDataSourceRepo(db)
	dtRepo := repository.NewDatasetRepo(db)
	dsSvc := NewDataSourceService(dsRepo, aead, mgr, cfg)
	qSvc := NewQueryService(dsRepo, dtRepo, aead, mgr, cfg, eng)
	dtSvc := NewDatasetService(dtRepo, dsRepo, dsSvc, qSvc, eng)
	return &dataEnv{db: db, dsRepo: dsRepo, dtRepo: dtRepo, aead: aead, mgr: mgr, cfg: cfg, dsSvc: dsSvc, qSvc: qSvc, dtSvc: dtSvc}
}

// makeBizSQLite 建一个带 sales 表的业务 SQLite 库并返回路径（测试造数，不经业务代码）。
func makeBizSQLite(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "biz.db")
	biz, err := gorm.Open(sqlite.Open(path), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	if err := biz.Exec("CREATE TABLE sales (month TEXT, amount REAL, year INTEGER)").Error; err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 12; i++ {
		if err := biz.Exec("INSERT INTO sales VALUES (?, ?, ?)",
			"2026-"+strconv.Itoa(i), float64(i)*100, 2026).Error; err != nil {
			t.Fatal(err)
		}
	}
	if sqlDB, e := biz.DB(); e == nil {
		_ = sqlDB.Close()
	}
	return path
}

func (e *dataEnv) createSQLiteDS(t *testing.T, name, path string) *DataSourceResp {
	t.Helper()
	status := entity.StatusEnabled
	resp, err := e.dsSvc.Create(context.Background(), 1, DataSourceReq{
		Name: name, Type: entity.DSSqlite, FilePath: path, Status: &status,
	})
	if err != nil {
		t.Fatalf("创建数据源失败: %v", err)
	}
	return resp
}

func bizErr(t *testing.T, err error) *errcode.BizError {
	t.Helper()
	if err == nil {
		t.Fatal("期望错误，得到 nil")
	}
	var e *errcode.BizError
	if !errors.As(err, &e) {
		t.Fatalf("期望 *errcode.BizError，实际 %T: %v", err, err)
	}
	return e
}

func TestDataSourceCreateMasksPassword(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()

	resp, err := env.dsSvc.Create(ctx, 1, DataSourceReq{
		Name: "订单库", Type: entity.DSMySQL, Host: "127.0.0.1", Port: 3306,
		Username: "root", Password: "s3cr3t!", DatabaseName: "demo",
	})
	if err != nil {
		t.Fatal(err)
	}
	if resp.Password != driver.MaskPassword {
		t.Fatalf("出参 password = %q, want 掩码", resp.Password)
	}
	raw, err := json.Marshal(resp)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "s3cr3t!") {
		t.Fatal("序列化后的响应包含明文口令")
	}

	ds, derr := env.dsSvc.GetEntity(ctx, resp.ID)
	if derr != nil {
		t.Fatal(derr)
	}
	if ds.PasswordCipher == "s3cr3t!" || ds.PasswordCipher == "" {
		t.Fatalf("库里应存密文, got %q", ds.PasswordCipher)
	}
	if plain, derr := env.aead.Decrypt(ds.PasswordCipher); derr != nil || plain != "s3cr3t!" {
		t.Fatalf("密文回解失败: %q %v", plain, derr)
	}
}

func TestDataSourceUpdateKeepsCipherOnMask(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()

	created, err := env.dsSvc.Create(ctx, 1, DataSourceReq{
		Name: "订单库", Type: entity.DSPostgres, Host: "h", Port: 5432,
		Username: "u", Password: "first-pw", DatabaseName: "d",
	})
	if err != nil {
		t.Fatal(err)
	}
	before, _ := env.dsSvc.GetEntity(ctx, created.ID)

	if _, err = env.dsSvc.Update(ctx, created.ID, DataSourceReq{
		Name: "订单库改名", Type: entity.DSPostgres, Host: "h", Port: 5432,
		Username: "u2", Password: driver.MaskPassword, DatabaseName: "d",
	}); err != nil {
		t.Fatal(err)
	}
	after, _ := env.dsSvc.GetEntity(ctx, created.ID)
	if after.PasswordCipher != before.PasswordCipher {
		t.Fatal("回传掩码时不得重写口令")
	}
	if after.Name != "订单库改名" || after.Username != "u2" {
		t.Fatalf("其它字段应正常更新: %#v", after)
	}

	if _, err = env.dsSvc.Update(ctx, created.ID, DataSourceReq{
		Name: "订单库改名", Type: entity.DSPostgres, Host: "h", Port: 5432,
		Username: "u2", Password: "second-pw", DatabaseName: "d",
	}); err != nil {
		t.Fatal(err)
	}
	again, _ := env.dsSvc.GetEntity(ctx, created.ID)
	if again.PasswordCipher == after.PasswordCipher {
		t.Fatal("给了新口令必须重写密文")
	}
	if p, _ := env.aead.Decrypt(again.PasswordCipher); p != "second-pw" {
		t.Fatalf("新口令解密结果 = %q", p)
	}
}

// TestDataSourceDisablePersistsZero 覆盖 GORM default:1 坑：创建即禁用与启停接口都必须落 0。
func TestDataSourceDisablePersistsZero(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()

	off := entity.StatusDisabled
	created, err := env.dsSvc.Create(ctx, 1, DataSourceReq{
		Name: "冷库存", Type: entity.DSSqlite, FilePath: filepath.Join(t.TempDir(), "cold.db"), Status: &off,
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.Status != entity.StatusDisabled {
		t.Fatalf("创建返回 status = %d", created.Status)
	}
	ds, _ := env.dsSvc.GetEntity(ctx, created.ID)
	if ds.Status != entity.StatusDisabled {
		t.Fatalf("库里 status = %d，禁用在创建路径被默认值洗掉了", ds.Status)
	}

	if err := env.dsSvc.SetStatus(ctx, created.ID, entity.StatusEnabled); err != nil {
		t.Fatal(err)
	}
	ds, _ = env.dsSvc.GetEntity(ctx, created.ID)
	if ds.Status != entity.StatusEnabled {
		t.Fatalf("启用后库里 status = %d", ds.Status)
	}
	if err := env.dsSvc.SetStatus(ctx, created.ID, entity.StatusDisabled); err != nil {
		t.Fatal(err)
	}
	ds, _ = env.dsSvc.GetEntity(ctx, created.ID)
	if ds.Status != entity.StatusDisabled {
		t.Fatalf("停用后库里 status = %d，必须走显式 Update(\"status\", 0)", ds.Status)
	}
}

func TestDataSourceDuplicateNameAndErrors(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()

	if _, err := env.dsSvc.Create(ctx, 1, DataSourceReq{
		Name: "dup", Type: entity.DSSqlite, FilePath: "a.db"}); err != nil {
		t.Fatal(err)
	}
	e := bizErr(t, func() error {
		_, err := env.dsSvc.Create(ctx, 1, DataSourceReq{Name: "dup", Type: entity.DSSqlite, FilePath: "b.db"})
		return err
	}())
	if e.Code.Code != "A0100" {
		t.Fatalf("重名应 A0100, got %s", e.Code.Code)
	}
	if e := bizErr(t, env.dsSvc.SetStatus(ctx, 9999, 1)); e.Code.Code != "B0501" {
		t.Fatalf("不存在应 B0501, got %s", e.Code.Code)
	}
	if _, err := env.dsSvc.Create(ctx, 1, DataSourceReq{Name: "坏类型", Type: "oracle"}); err == nil {
		t.Fatal("未知类型必须报错")
	}
}

func TestDataSourceDeleteRefCount(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()
	ds := env.createSQLiteDS(t, "带集库", filepath.Join(t.TempDir(), "x.db"))

	d := &entity.BiDataSet{Name: "集A", DataSourceID: ds.ID, SQLText: "SELECT 1", Status: entity.StatusEnabled}
	if err := env.dtRepo.Create(ctx, d); err != nil {
		t.Fatal(err)
	}
	e := bizErr(t, env.dsSvc.Delete(ctx, ds.ID))
	if e.Code.Code != "B0503" {
		t.Fatalf("被引用删除应 B0503, got %s", e.Code.Code)
	}
	data, ok := e.Data.(map[string]any)
	if !ok || data["refCount"] != int64(1) {
		t.Fatalf("data.refCount = %#v", e.Data)
	}

	if err := env.dtRepo.Delete(ctx, d.ID); err != nil {
		t.Fatal(err)
	}
	if err := env.dsSvc.Delete(ctx, ds.ID); err != nil {
		t.Fatalf("解除引用后删除应成功: %v", err)
	}
	if _, err := env.dsSvc.Get(ctx, ds.ID); bizErr(t, err).Code.Code != "B0501" {
		t.Fatal("删除后应 404 语义")
	}
}

func TestDataSourceTestAndTables(t *testing.T) {
	env := setupData(t)
	ctx := context.Background()
	path := makeBizSQLite(t)
	ds := env.createSQLiteDS(t, "演示sqlite", path)

	res, err := env.dsSvc.Test(ctx, DataSourceReq{ID: &ds.ID})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Success || res.ServerInfo == "" {
		t.Fatalf("已存 sqlite 数据源测试应成功: %#v", res)
	}

	badType := "mysql"
	res2, err := env.dsSvc.Test(ctx, DataSourceReq{
		Name: "连不上", Type: badType, Host: "127.0.0.1", Port: 1, Username: "u", DatabaseName: "d", Password: "s3cr3t",
	})
	if err != nil {
		t.Fatalf("连接失败不得抛错（200 + success=false）: %v", err)
	}
	if res2.Success || res2.Reason == "" {
		t.Fatalf("失败结果缺少 reason: %#v", res2)
	}
	if strings.Contains(res2.Reason, "s3cr3t") {
		t.Fatal("reason 泄漏口令")
	}

	tables, err := env.dsSvc.Tables(ctx, ds.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(tables) != 1 || tables[0].Name != "sales" {
		t.Fatalf("tables = %#v", tables)
	}

	offDS := env.createSQLiteDS(t, "禁用库", path)
	if err := env.dsSvc.SetStatus(ctx, offDS.ID, entity.StatusDisabled); err != nil {
		t.Fatal(err)
	}
	if e := bizErr(t, func() error { _, err := env.dsSvc.Tables(ctx, offDS.ID); return err }()); e.Code.Code != "B0502" {
		t.Fatalf("禁用的数据源列库表应 B0502, got %s", e.Code.Code)
	}
}
