package repository

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/testutil"
	"kama/backend/pkg/pagex"
)

func typesJSON(s string) types.JSONRaw { return types.JSONRaw(s) }

func newDS(name string) *entity.BiDataSource {
	return &entity.BiDataSource{Name: name, Type: entity.DSSqlite, FilePath: "data/" + name + ".db", Status: entity.StatusEnabled}
}

func TestDataSourceRepoCRUDAndSoftDelete(t *testing.T) {
	db := testutil.OpenSQLite(t)
	repo := NewDataSourceRepo(db)
	ctx := context.Background()

	ds := newDS("订单库")
	if err := repo.Create(ctx, ds); err != nil {
		t.Fatal(err)
	}
	if ds.ID == 0 {
		t.Fatal("Create 应回填自增 ID")
	}

	// 重名校验（软删过滤）
	n, err := repo.CountByName(ctx, "订单库", 0)
	if err != nil || n != 1 {
		t.Fatalf("CountByName = %d, %v", n, err)
	}
	if _, err := repo.CountByName(ctx, "订单库", ds.ID); err != nil {
		t.Fatal(err)
	}

	// 软删后同名可复用
	if err := repo.Delete(ctx, ds.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Get(ctx, ds.ID); !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatalf("软删后 Get 应 RecordNotFound, got %v", err)
	}
	if n, _ := repo.CountByName(ctx, "订单库", 0); n != 0 {
		t.Fatalf("软删记录不应计入重名检查, got %d", n)
	}
	if err := repo.Create(ctx, newDS("订单库")); err != nil {
		t.Fatalf("软删后同名重建应成功: %v", err)
	}
}

// TestDataSourceRepoStatusZeroPersists 钉死 GORM 已知坑：
// 带 default:1 的 status 列在结构体零值时不落列，禁用必须走显式列更新。
func TestDataSourceRepoStatusZeroPersists(t *testing.T) {
	db := testutil.OpenSQLite(t)
	repo := NewDataSourceRepo(db)
	ctx := context.Background()

	ds := newDS("待禁用库")
	ds.Status = entity.StatusDisabled
	if err := repo.Create(ctx, ds); err != nil {
		t.Fatal(err)
	}
	// Create 走结构体插入，零值 status 被库默认值洗成 1 —— 这正是坑，业务层创建后必须补一次 SetStatus。
	reloaded, err := repo.Get(ctx, ds.ID)
	if err != nil {
		t.Fatal(err)
	}
	if reloaded.Status != entity.StatusDisabled {
		t.Logf("确认坑存在：Create(status=0) 落库为 %d，业务层需显式 SetStatus 纠正", reloaded.Status)
	}
	if err := repo.SetStatus(ctx, ds.ID, entity.StatusDisabled); err != nil {
		t.Fatal(err)
	}
	back, err := repo.Get(ctx, ds.ID)
	if err != nil {
		t.Fatal(err)
	}
	if back.Status != entity.StatusDisabled {
		t.Fatalf("SetStatus(0) 后库里仍是 %d，禁用未落库", back.Status)
	}

	// Update 的 map 全列更新同样必须能写 0
	back.Status = entity.StatusDisabled
	back.Name = "待禁用库"
	if err := repo.Update(ctx, back); err != nil {
		t.Fatal(err)
	}
	if again, _ := repo.Get(ctx, ds.ID); again.Status != entity.StatusDisabled {
		t.Fatalf("Update(status=0) 后库里是 %d", again.Status)
	}
}

func TestDataSourceRepoListAndCounts(t *testing.T) {
	db := testutil.OpenSQLite(t)
	repo := NewDataSourceRepo(db)
	drepo := NewDatasetRepo(db)
	ctx := context.Background()

	for _, name := range []string{"源一", "源二", "源三"} {
		ds := newDS(name)
		if err := repo.Create(ctx, ds); err != nil {
			t.Fatal(err)
		}
	}
	ds2 := &entity.BiDataSource{}
	if err := db.Where("name = ?", "源二").First(ds2).Error; err != nil {
		t.Fatal(err)
	}
	d := &entity.BiDataSet{Name: "月度销售额", DataSourceID: ds2.ID, SQLText: "SELECT 1", Status: entity.StatusEnabled}
	if err := drepo.Create(ctx, d); err != nil {
		t.Fatal(err)
	}

	list, total, err := repo.List(ctx, DataSourceFilter{Keyword: "源", Page: pagex.Page{Page: 1, PageSize: 2}})
	if err != nil {
		t.Fatal(err)
	}
	if total != 3 || len(list) != 2 {
		t.Fatalf("分页错误 total=%d len=%d", total, len(list))
	}

	n, err := repo.CountDatasetsByDataSource(ctx, ds2.ID)
	if err != nil || n != 1 {
		t.Fatalf("引用计数 = %d, %v", n, err)
	}
	counts, err := repo.CountDatasetsByIDs(ctx, []uint{ds2.ID})
	if err != nil || counts[ds2.ID] != 1 {
		t.Fatalf("批量引用计数 = %#v, %v", counts, err)
	}
}

func TestDatasetRepoWidgetRefsScan(t *testing.T) {
	db := testutil.OpenSQLite(t)
	ctx := context.Background()
	repo := NewDatasetRepo(db)

	d := &entity.BiDataSet{Name: "被引用集", DataSourceID: 1, SQLText: "SELECT 1", Status: entity.StatusEnabled}
	if err := repo.Create(ctx, d); err != nil {
		t.Fatal(err)
	}
	d2 := &entity.BiDataSet{Name: "无人引用", DataSourceID: 1, SQLText: "SELECT 2", Status: entity.StatusEnabled}
	if err := repo.Create(ctx, d2); err != nil {
		t.Fatal(err)
	}

	widgets := []entity.BiScreenWidget{
		{ScreenID: 1, Type: "line", Name: "w1", DataConfigJSON: typesJSON(fmt.Sprintf(`{"kind":"dataset","datasetId":%d,"params":{}}`, d.ID))},
		{ScreenID: 1, Type: "bar", Name: "w2", DataConfigJSON: typesJSON(`{"kind":"dataset","datasetId": 123456789}`)},
	}
	for i := range widgets {
		if err := db.Create(&widgets[i]).Error; err != nil {
			t.Fatalf("造组件失败: %v", err)
		}
	}
	n, err := repo.CountWidgetRefs(ctx, d.ID)
	if err != nil {
		t.Fatal(err)
	}
	if n != 1 {
		t.Fatalf("引用计数 = %d, want 1", n)
	}
	if n2, _ := repo.CountWidgetRefs(ctx, d2.ID); n2 != 0 {
		t.Fatalf("无人引用的数据集计数 = %d, want 0", n2)
	}
}
