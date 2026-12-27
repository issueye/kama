package repository_test

import (
	"context"
	"testing"
	"time"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/testutil"
	"kama/backend/pkg/pagex"
)

func setupScreenRepo(t *testing.T) (*repository.ScreenRepo, *gorm.DB) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	return repository.NewScreenRepo(db), db
}

func newScreen(t *testing.T, repo *repository.ScreenRepo, name, code, category, status string) *entity.BiScreen {
	t.Helper()
	row := &entity.BiScreen{
		Name: name, Code: code, Category: category,
		Width: 1920, Height: 1080,
		FitMode: entity.FitScale, Theme: entity.ScreenThemeDark,
		Status: status, OwnerID: 1,
	}
	if err := repo.Create(context.Background(), row); err != nil {
		t.Fatalf("创建大屏 %s 失败: %v", code, err)
	}
	if row.ID == 0 {
		t.Fatalf("创建大屏 %s 后未回填主键", code)
	}
	return row
}

// 显式赋值的 status/width 必须原样落库：带 default 标签的列一旦被 GORM 用库默认值兜底，
// 就说明 service 层"显式赋值"的要求没生效。
func TestScreenRepo_FindReturnsExplicitValues(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	created := newScreen(t, repo, "销售总览", "scr-a1", "销售", entity.ScreenDraft)

	back, err := repo.FindByID(context.Background(), created.ID)
	if err != nil || back == nil {
		t.Fatalf("FindByID = (%v, %v)，期望命中", back, err)
	}
	if back.Status != entity.ScreenDraft || back.Width != 1920 || back.Height != 1080 {
		t.Errorf("回读 = status=%s w=%d h=%d，期望 draft/1920/1080", back.Status, back.Width, back.Height)
	}

	byCode, err := repo.FindByCode(context.Background(), "scr-a1")
	if err != nil || byCode == nil || byCode.ID != created.ID {
		t.Fatalf("FindByCode = (%v, %v)，期望命中同一条", byCode, err)
	}
}

func TestScreenRepo_FindMissingReturnsNilNil(t *testing.T) {
	repo, _ := setupScreenRepo(t)

	row, err := repo.FindByID(context.Background(), 4242)
	if err != nil || row != nil {
		t.Errorf("不存在的 id 应返回 (nil, nil)，实际 (%v, %v)", row, err)
	}
	if row, err = repo.FindByCode(context.Background(), "nope"); err != nil || row != nil {
		t.Errorf("不存在的 code 应返回 (nil, nil)，实际 (%v, %v)", row, err)
	}
}

func TestScreenRepo_UpdateWritesOnlyGivenColumns(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	created := newScreen(t, repo, "旧名", "scr-upd", "销售", entity.ScreenDraft)

	if err := repo.Update(context.Background(), created.ID, map[string]any{"name": "新名"}); err != nil {
		t.Fatalf("Update 失败: %v", err)
	}
	back, err := repo.FindByID(context.Background(), created.ID)
	if err != nil || back == nil {
		t.Fatalf("回读失败: %v", err)
	}
	if back.Name != "新名" {
		t.Errorf("name = %s，期望 新名", back.Name)
	}
	// 未被点名的列不得被写成零值。
	if back.Width != 1920 || back.Status != entity.ScreenDraft || back.Code != "scr-upd" {
		t.Errorf("未更新列被改写: w=%d status=%s code=%s", back.Width, back.Status, back.Code)
	}
}

func TestScreenRepo_UpdateStatusKeepsPublishAtWhenNil(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	created := newScreen(t, repo, "状态屏", "scr-st", "销售", entity.ScreenDraft)

	at := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	token := "0123456789abcdef0123456789abcdef0123456789abcdef"
	if err := repo.UpdateStatus(context.Background(), created.ID, entity.ScreenPublished, &at, &token); err != nil {
		t.Fatalf("发布失败: %v", err)
	}
	back, _ := repo.FindByID(context.Background(), created.ID)
	if back.Status != entity.ScreenPublished || back.PublishAt == nil || !back.PublishAt.Equal(at) {
		t.Fatalf("发布后 = %+v，期望 published 且 publishAt=%s", back, at)
	}
	if back.PublishToken != token {
		t.Fatalf("发布应落投放令牌，实际 %q", back.PublishToken)
	}

	// 下线时 publishToken 传 nil：令牌必须原样保留（DOC-04 §3.7 令牌只铸不改）。
	if err := repo.UpdateStatus(context.Background(), created.ID, entity.ScreenOffline, nil, nil); err != nil {
		t.Fatalf("下线失败: %v", err)
	}
	back, _ = repo.FindByID(context.Background(), created.ID)
	if back.Status != entity.ScreenOffline {
		t.Errorf("status = %s，期望 offline", back.Status)
	}
	if back.PublishToken != token {
		t.Errorf("下线不应抹掉 publishToken，实际 %q", back.PublishToken)
	}
	if back.PublishAt == nil || !back.PublishAt.Equal(at) {
		t.Errorf("下线不应抹掉 publishAt，实际 %v", back.PublishAt)
	}
}

func TestScreenRepo_DeleteIsSoft(t *testing.T) {
	repo, db := setupScreenRepo(t)
	created := newScreen(t, repo, "待删", "scr-del", "销售", entity.ScreenDraft)

	deleted, err := repo.Delete(context.Background(), created.ID)
	if err != nil || !deleted {
		t.Fatalf("Delete = (%v, %v)，期望 (true, nil)", deleted, err)
	}
	if again, err := repo.Delete(context.Background(), created.ID); err != nil || again {
		t.Errorf("重复删除应返回 (false, nil)，实际 (%v, %v)", again, err)
	}
	if row, _ := repo.FindByID(context.Background(), created.ID); row != nil {
		t.Errorf("软删后仍可读到: %+v", row)
	}
	var raw entity.BiScreen
	if err := db.Unscoped().First(&raw, created.ID).Error; err != nil {
		t.Errorf("软删应保留物理行: %v", err)
	}
}

func TestScreenRepo_ListFiltersAndPaging(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	ctx := context.Background()
	newScreen(t, repo, "华东销售", "scr-1", "销售", entity.ScreenPublished)
	newScreen(t, repo, "华南销售", "scr-2", "销售", entity.ScreenDraft)
	newScreen(t, repo, "仓储监控", "scr-3", "仓储", entity.ScreenPublished)

	counts := func(f repository.ScreenFilter) (int64, int) {
		t.Helper()
		list, total, err := repo.List(ctx, pagex.Page{Page: 1, PageSize: 20}, f)
		if err != nil {
			t.Fatalf("List(%+v) 失败: %v", f, err)
		}
		return total, len(list)
	}
	if total, n := counts(repository.ScreenFilter{}); total != 3 || n != 3 {
		t.Errorf("无条件 = total %d / len %d，期望 3/3", total, n)
	}
	if total, _ := counts(repository.ScreenFilter{Category: "销售"}); total != 2 {
		t.Errorf("category=销售 total = %d，期望 2", total)
	}
	if total, _ := counts(repository.ScreenFilter{Status: entity.ScreenPublished}); total != 2 {
		t.Errorf("status=published total = %d，期望 2", total)
	}
	if total, _ := counts(repository.ScreenFilter{Keyword: "销售"}); total != 2 {
		t.Errorf("keyword=销售 total = %d，期望 2", total)
	}
	// 关键字里的 % 必须按字面量匹配，不能被当成通配符。
	if total, _ := counts(repository.ScreenFilter{Keyword: "%"}); total != 0 {
		t.Errorf("keyword=%% 命中 %d 条，期望 0（通配符未转义）", total)
	}
	if total, _ := counts(repository.ScreenFilter{Keyword: "scr-3"}); total != 1 {
		t.Errorf("按 code 搜索 total = %d，期望 1", total)
	}

	// 排序白名单：未知字段回落默认 updated_at desc，不报错也不注入。
	if _, _, err := repo.List(ctx, pagex.Page{Page: 1, PageSize: 1, Sort: "password:asc"}, repository.ScreenFilter{}); err != nil {
		t.Errorf("非法 sort 应回落默认排序，实际报错: %v", err)
	}
	list, total, err := repo.List(ctx, pagex.Page{Page: 2, PageSize: 2, Sort: "id:asc"}, repository.ScreenFilter{})
	if err != nil {
		t.Fatalf("分页查询失败: %v", err)
	}
	if total != 3 || len(list) != 1 || list[0].Code != "scr-3" {
		t.Errorf("第 2 页 = %d 条 / total %d / %+v，期望 1 条且为 scr-3", len(list), total, codesOf(list))
	}
}

func TestScreenRepo_ListNormalizesPageSize(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	for i := 0; i < 3; i++ {
		newScreen(t, repo, time.Now().String(), "scr-n"+string(rune('a'+i)), "销售", entity.ScreenDraft)
	}
	list, _, err := repo.List(context.Background(), pagex.Page{PageSize: 1000}, repository.ScreenFilter{})
	if err != nil {
		t.Fatalf("List 失败: %v", err)
	}
	if len(list) != 3 {
		t.Errorf("命中 %d 条，期望 3（pageSize 应被收敛到 200 而不是拒绝）", len(list))
	}
}

func TestScreenRepo_CategoryOptions(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	ctx := context.Background()
	newScreen(t, repo, "A", "scr-c1", "销售", entity.ScreenDraft)
	newScreen(t, repo, "B", "scr-c2", "仓储", entity.ScreenDraft)
	newScreen(t, repo, "C", "scr-c3", "销售", entity.ScreenDraft)
	newScreen(t, repo, "D", "scr-c4", "", entity.ScreenDraft) // 空类别不进下拉

	got, err := repo.CategoryOptions(ctx)
	if err != nil {
		t.Fatalf("CategoryOptions 失败: %v", err)
	}
	if len(got) != 2 || got[0] != "仓储" || got[1] != "销售" {
		t.Errorf("类别 = %v，期望 [仓储 销售]（去重 + 升序 + 去空）", got)
	}
}

func TestScreenRepo_UniqueCountersExcludeSelf(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	ctx := context.Background()
	a := newScreen(t, repo, "重名", "scr-dup", "销售", entity.ScreenDraft)

	if n, err := repo.CountByCode(ctx, "scr-dup", 0); err != nil || n != 1 {
		t.Errorf("CountByCode = (%d, %v)，期望 1", n, err)
	}
	if n, err := repo.CountByCode(ctx, "scr-dup", a.ID); err != nil || n != 0 {
		t.Errorf("排除自身后 CountByCode = (%d, %v)，期望 0", n, err)
	}
	if n, err := repo.CountByName(ctx, "重名", 0); err != nil || n != 1 {
		t.Errorf("CountByName = (%d, %v)，期望 1", n, err)
	}
	if n, err := repo.CountByName(ctx, "不存在", 0); err != nil || n != 0 {
		t.Errorf("CountByName 未命中 = (%d, %v)，期望 0", n, err)
	}
}

// 软删不释放 code（库级唯一）：仓储查重会漏判，因此 service 必须能接住驱动的唯一冲突。
func TestScreenRepo_CodeStaysTakenAfterSoftDelete(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	ctx := context.Background()
	a := newScreen(t, repo, "占用", "scr-taken", "销售", entity.ScreenDraft)
	if _, err := repo.Delete(ctx, a.ID); err != nil {
		t.Fatalf("软删失败: %v", err)
	}
	if n, _ := repo.CountByCode(ctx, "scr-taken", 0); n != 0 {
		t.Errorf("软删后查重 = %d，期望 0（查重只看未删行）", n)
	}
	if err := repo.Create(ctx, &entity.BiScreen{Name: "复用", Code: "scr-taken", Width: 1920, Height: 1080, Status: entity.ScreenDraft}); err == nil {
		t.Error("复用已软删的 code 应撞库级唯一索引，实际插入成功")
	}
}

func TestScreenRepo_TransactionRollback(t *testing.T) {
	repo, db := setupScreenRepo(t)
	ctx := context.Background()

	sentinel := gorm.ErrInvalidDB
	err := repo.Transaction(ctx, func(tx *gorm.DB) error {
		if err := repo.WithTx(tx).Create(ctx, &entity.BiScreen{
			Name: "事务内", Code: "scr-tx", Width: 1920, Height: 1080, Status: entity.ScreenDraft,
		}); err != nil {
			return err
		}
		// 事务内可见。
		if row, err := repo.WithTx(tx).FindByCode(ctx, "scr-tx"); err != nil || row == nil {
			t.Errorf("事务内应读到自己写的行: (%v, %v)", row, err)
		}
		return sentinel
	})
	if err != sentinel {
		t.Errorf("Transaction 应原样上抛回调错误，实际 %v", err)
	}
	var n int64
	if err := db.Unscoped().Model(&entity.BiScreen{}).Where("code = ?", "scr-tx").Count(&n).Error; err != nil {
		t.Fatalf("统计失败: %v", err)
	}
	if n != 0 {
		t.Errorf("回滚后残留 %d 行，期望 0", n)
	}
}

func TestScreenRepo_TransactionCommit(t *testing.T) {
	repo, _ := setupScreenRepo(t)
	ctx := context.Background()

	if err := repo.Transaction(ctx, func(tx *gorm.DB) error {
		return repo.WithTx(tx).Create(ctx, &entity.BiScreen{
			Name: "提交", Code: "scr-tx-ok", Width: 1920, Height: 1080, Status: entity.ScreenDraft,
		})
	}); err != nil {
		t.Fatalf("事务提交失败: %v", err)
	}
	if row, _ := repo.FindByCode(ctx, "scr-tx-ok"); row == nil {
		t.Error("提交后应能读到")
	}
}

func codesOf(list []entity.BiScreen) []string {
	out := make([]string, 0, len(list))
	for i := range list {
		out = append(out, list[i].Code)
	}
	return out
}
