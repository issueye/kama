package repository_test

import (
	"context"
	"errors"
	"strconv"
	"testing"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/repository"
	"bi/internal/testutil"
)

func setupWidgetRepo(t *testing.T) (*repository.WidgetRepo, *gorm.DB) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	return repository.NewWidgetRepo(db), db
}

func widgetRow(screenID uint, z int, name string, id ...uint) entity.BiScreenWidget {
	w := entity.BiScreenWidget{
		ScreenID: screenID, Type: "bar", Name: name,
		X: z * 10, Y: 0, W: 200, H: 200, Z: z,
		OptionJSON:     types.JSONRaw(`{"i":` + strconv.Itoa(z) + `}`),
		DataConfigJSON: types.JSONRaw(`{"kind":"static","value":1}`),
	}
	if len(id) > 0 {
		w.ID = id[0]
	}
	return w
}

func replaceWidgets(t *testing.T, db *gorm.DB, repo *repository.WidgetRepo, screenID uint, rows []entity.BiScreenWidget) {
	t.Helper()
	if err := db.Transaction(func(tx *gorm.DB) error {
		return repo.Replace(tx, screenID, rows)
	}); err != nil {
		t.Fatalf("Replace 失败: %v", err)
	}
}

func countAllWidgets(t *testing.T, db *gorm.DB, screenID uint) int64 {
	t.Helper()
	var n int64
	if err := db.Unscoped().Model(&entity.BiScreenWidget{}).Where("screen_id = ?", screenID).Count(&n).Error; err != nil {
		t.Fatalf("统计组件失败: %v", err)
	}
	return n
}

func TestWidgetRepo_ListByScreenOrdersByZ(t *testing.T) {
	repo, db := setupWidgetRepo(t)
	ctx := context.Background()

	// 故意乱序落库，读回必须按 z 升序。
	replaceWidgets(t, db, repo, 1, []entity.BiScreenWidget{widgetRow(1, 2, "b"), widgetRow(1, 1, "a"), widgetRow(1, 3, "c")})
	got, err := repo.ListByScreen(ctx, 1)
	if err != nil {
		t.Fatalf("ListByScreen 失败: %v", err)
	}
	if len(got) != 3 || got[0].Name != "a" || got[1].Name != "b" || got[2].Name != "c" {
		t.Fatalf("顺序 = %v，期望 a,b,c", widgetNames(got))
	}
	// JSON 列透传：读回应是原样文本。
	if string(got[0].OptionJSON) != `{"i":1}` {
		t.Errorf("option 透传失败: %s", got[0].OptionJSON)
	}
}

func TestWidgetRepo_ReplaceKeepsSubmittedIDs(t *testing.T) {
	repo, db := setupWidgetRepo(t)
	ctx := context.Background()

	replaceWidgets(t, db, repo, 1, []entity.BiScreenWidget{widgetRow(1, 1, "a"), widgetRow(1, 2, "b")})
	first, err := repo.ListByScreen(ctx, 1)
	if err != nil || len(first) != 2 {
		t.Fatalf("首轮保存失败: %d 条 / %v", len(first), err)
	}

	// 二次保存：a 带原 id 更新、b 不出现即删除、c 新增。
	next := []entity.BiScreenWidget{widgetRow(1, 1, "a-renamed", first[0].ID), widgetRow(1, 2, "c")}
	replaceWidgets(t, db, repo, 1, next)

	got, _ := repo.ListByScreen(ctx, 1)
	if len(got) != 2 {
		t.Fatalf("组件数 = %d，期望 2", len(got))
	}
	if got[0].ID != first[0].ID || got[0].Name != "a-renamed" {
		t.Errorf("更新项 id 应稳定: got id=%d name=%s，期望 %d/a-renamed", got[0].ID, got[0].Name, first[0].ID)
	}
	if got[1].Name != "c" || got[1].ID == 0 {
		t.Errorf("新增项未回填 id: %+v", got[1])
	}
	// Replace 必须把自增 id 回写进入参切片，service 靠它生成 tempId 映射。
	if next[1].ID == 0 {
		t.Error("Replace 未回写入参切片的自增 id")
	}
}

func TestWidgetRepo_ReplacePhysicallyClears(t *testing.T) {
	repo, db := setupWidgetRepo(t)

	replaceWidgets(t, db, repo, 1, []entity.BiScreenWidget{widgetRow(1, 1, "a"), widgetRow(1, 2, "b")})
	got, _ := repo.ListByScreen(context.Background(), 1)
	// 造一行软删墓碑：组件表不留软删数据，Replace 必须连它一起物理清掉。
	if err := db.Delete(&entity.BiScreenWidget{}, got[0].ID).Error; err != nil {
		t.Fatalf("造墓碑失败: %v", err)
	}
	if n := countAllWidgets(t, db, 1); n != 2 {
		t.Fatalf("物理行数 = %d，期望 2（软删不应减少物理行）", n)
	}

	replaceWidgets(t, db, repo, 1, []entity.BiScreenWidget{widgetRow(1, 1, "a")})
	if n := countAllWidgets(t, db, 1); n != 1 {
		t.Errorf("全量替换后物理行数 = %d，期望 1（组件不做软删）", n)
	}

	replaceWidgets(t, db, repo, 1, nil)
	if n := countAllWidgets(t, db, 1); n != 0 {
		t.Errorf("空数组应清空该屏，物理行数 = %d", n)
	}
}

// 空数组只清目标屏，别的大屏的组件一行都不能少。
func TestWidgetRepo_ReplaceScopedToScreen(t *testing.T) {
	repo, db := setupWidgetRepo(t)

	replaceWidgets(t, db, repo, 1, []entity.BiScreenWidget{widgetRow(1, 1, "a")})
	replaceWidgets(t, db, repo, 2, []entity.BiScreenWidget{widgetRow(2, 1, "b"), widgetRow(2, 2, "c")})
	replaceWidgets(t, db, repo, 1, nil)

	if n := countAllWidgets(t, db, 1); n != 0 {
		t.Errorf("屏 1 行数 = %d，期望 0", n)
	}
	if n := countAllWidgets(t, db, 2); n != 2 {
		t.Errorf("屏 2 行数 = %d，期望 2（被误删）", n)
	}
}

// 全量保存中途失败必须整体回滚：已删的旧组件要能跟新组件一起回到事务前状态。
func TestWidgetRepo_ReplaceRollsBackWithTransaction(t *testing.T) {
	repo, db := setupWidgetRepo(t)
	ctx := context.Background()
	replaceWidgets(t, db, repo, 1, []entity.BiScreenWidget{widgetRow(1, 1, "a"), widgetRow(1, 2, "b")})

	boom := errors.New("boom")
	err := db.Transaction(func(tx *gorm.DB) error {
		if err := repo.Replace(tx, 1, []entity.BiScreenWidget{widgetRow(1, 1, "只留一个")}); err != nil {
			return err
		}
		if got, _ := repo.WithTx(tx).ListByScreen(ctx, 1); len(got) != 1 {
			t.Errorf("事务内应看到替换结果，实际 %d 条", len(got))
		}
		return boom
	})
	if err != boom {
		t.Fatalf("应原样上抛回调错误，实际 %v", err)
	}
	if n := countAllWidgets(t, db, 1); n != 2 {
		t.Errorf("回滚后组件数 = %d，期望仍为 2", n)
	}
	got, _ := repo.ListByScreen(ctx, 1)
	if len(got) != 2 || got[0].Name != "a" {
		t.Errorf("回滚后数据被污染: %v", widgetNames(got))
	}
}

func TestWidgetRepo_ReplaceRejectsNilTx(t *testing.T) {
	repo, _ := setupWidgetRepo(t)
	if err := repo.Replace(nil, 1, nil); err == nil {
		t.Error("Replace 应拒绝 nil 事务句柄，避免误在事务外执行")
	}
}

func TestWidgetRepo_Counts(t *testing.T) {
	repo, db := setupWidgetRepo(t)
	ctx := context.Background()
	replaceWidgets(t, db, repo, 1, []entity.BiScreenWidget{widgetRow(1, 1, "a"), widgetRow(1, 2, "b")})
	replaceWidgets(t, db, repo, 2, []entity.BiScreenWidget{widgetRow(2, 1, "c")})

	if n, err := repo.CountByScreen(ctx, 1); err != nil || n != 2 {
		t.Errorf("CountByScreen(1) = (%d, %v)，期望 2", n, err)
	}
	if n, err := repo.CountByScreen(ctx, 99); err != nil || n != 0 {
		t.Errorf("CountByScreen(99) = (%d, %v)，期望 0", n, err)
	}
	counts, err := repo.CountByScreens(ctx, []uint{1, 2, 3})
	if err != nil {
		t.Fatalf("CountByScreens 失败: %v", err)
	}
	if counts[1] != 2 || counts[2] != 1 {
		t.Errorf("批量计数 = %v，期望 1→2 2→1", counts)
	}
	if _, ok := counts[3]; ok {
		t.Errorf("空屏不应出现在 map 里: %v", counts)
	}
	if empty, err := repo.CountByScreens(ctx, nil); err != nil || len(empty) != 0 {
		t.Errorf("空入参 = (%v, %v)，期望空 map", empty, err)
	}
}

func TestWidgetRepo_FindAndDeleteScopedToScreen(t *testing.T) {
	repo, db := setupWidgetRepo(t)
	ctx := context.Background()
	replaceWidgets(t, db, repo, 1, []entity.BiScreenWidget{widgetRow(1, 1, "a")})
	kept, _ := repo.ListByScreen(ctx, 1)

	if w, err := repo.FindByID(ctx, 2, kept[0].ID); err != nil || w != nil {
		t.Errorf("跨屏取组件应视为不存在，实际 (%v, %v)", w, err)
	}
	if w, err := repo.FindByID(ctx, 1, kept[0].ID); err != nil || w == nil {
		t.Errorf("本屏组件应命中，实际 (%v, %v)", w, err)
	}
	if ok, err := repo.Delete(ctx, 2, kept[0].ID); err != nil || ok {
		t.Errorf("跨屏条件删除应未命中，实际 (%v, %v)", ok, err)
	}
	if ok, err := repo.Delete(ctx, 1, kept[0].ID); err != nil || !ok {
		t.Errorf("删除应命中，实际 (%v, %v)", ok, err)
	}
	if ok, err := repo.Delete(ctx, 1, kept[0].ID); err != nil || ok {
		t.Errorf("重复删除应未命中，实际 (%v, %v)", ok, err)
	}
}

func TestWidgetRepo_NextZ(t *testing.T) {
	repo, db := setupWidgetRepo(t)
	ctx := context.Background()

	if z, err := repo.NextZ(ctx, 7); err != nil || z != 1 {
		t.Errorf("空屏 NextZ = (%d, %v)，期望 1", z, err)
	}
	replaceWidgets(t, db, repo, 7, []entity.BiScreenWidget{widgetRow(7, 3, "a"), widgetRow(7, 5, "b")})
	if z, err := repo.NextZ(ctx, 7); err != nil || z != 6 {
		t.Errorf("NextZ = (%d, %v)，期望 6", z, err)
	}
}

func TestWidgetRepo_ExistingDatasetIDs(t *testing.T) {
	repo, db := setupWidgetRepo(t)
	ctx := context.Background()

	ds := []entity.BiDataSet{
		{Name: "月度销售额", DataSourceID: 1, SQLText: "SELECT 1", Status: entity.StatusEnabled, CreatorID: 1},
		{Name: "将被删除", DataSourceID: 1, SQLText: "SELECT 1", Status: entity.StatusEnabled, CreatorID: 1},
	}
	if err := db.Create(&ds).Error; err != nil {
		t.Fatalf("造数据集失败: %v", err)
	}
	if err := db.Delete(&entity.BiDataSet{}, ds[1].ID).Error; err != nil {
		t.Fatalf("软删数据集失败: %v", err)
	}

	found, err := repo.ExistingDatasetIDs(ctx, []uint{ds[0].ID, ds[1].ID, 999})
	if err != nil {
		t.Fatalf("ExistingDatasetIDs 失败: %v", err)
	}
	if !found[ds[0].ID] {
		t.Error("未删数据集应命中")
	}
	if found[ds[1].ID] || found[999] {
		t.Errorf("软删或不存在的 datasetId 不应命中: %v", found)
	}
	if empty, err := repo.ExistingDatasetIDs(ctx, nil); err != nil || len(empty) != 0 {
		t.Errorf("空入参 = (%v, %v)，期望空 map", empty, err)
	}
}

func widgetNames(rows []entity.BiScreenWidget) []string {
	out := make([]string, 0, len(rows))
	for i := range rows {
		out = append(out, rows[i].Name)
	}
	return out
}
