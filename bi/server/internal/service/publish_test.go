package service

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"testing"

	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"

	"bi/internal/driver"
	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/repository"
)

// 投放免登录通道（DOC-04 §3.19 #99~#101）的服务层用例：
// 全部走真库真数据集（testutil.OpenSQLite + 外部 SQLite 业务库），不 mock。

// publishEnv 在数据域测试环境之上叠加大屏与投放编排：
// 白名单要同时用到大屏组件与真数据集，只有整链路才证明得了「只放行该屏引用的数据集」。
type publishEnv struct {
	*dataEnv
	screens  *ScreenService
	widgets  *WidgetService
	announce *AnnouncementService
	publish  *PublishService
}

func setupPublish(t *testing.T) (context.Context, *publishEnv) {
	t.Helper()

	data := setupData(t)
	screenRepo := repository.NewScreenRepo(data.db)
	widgetRepo := repository.NewWidgetRepo(data.db)
	screenSvc := NewScreenService(screenRepo, widgetRepo, data.dtRepo, data.dsRepo, nil, nil)
	widgetSvc := NewWidgetService(screenRepo, widgetRepo)
	announceSvc := NewAnnouncementService(repository.NewAnnouncementRepo(data.db))
	env := &publishEnv{
		dataEnv:  data,
		screens:  screenSvc,
		widgets:  widgetSvc,
		announce: announceSvc,
		publish:  NewPublishService(screenSvc, data.qSvc, announceSvc),
	}
	return context.Background(), env
}

// publishFixture 造一张已发布大屏：可视组件引用数据集 A，hidden=true 的 dataset 型非可视组件引用 B，
// 数据集 C 存在但未被任何组件引用（越界项）。
type publishFixture struct {
	screenID uint
	code     string
	token    string
	datasetA uint
	datasetB uint
	datasetC uint
}

func (e *publishEnv) publishFixture(t *testing.T, ctx context.Context) *publishFixture {
	t.Helper()

	ds := e.createSQLiteDS(t, "投放业务库", makeBizSQLite(t))
	mkDataset := func(name, sqlText string) uint {
		out, err := e.dtSvc.Create(ctx, 1, DatasetReq{
			Name: name, DataSourceID: ds.ID, SQLText: sqlText,
			Params: []driver.DatasetParam{{Name: "year", Label: "年份", DefaultValue: "2026", Required: true}},
		})
		if err != nil {
			t.Fatalf("创建数据集 %s 失败: %v", name, err)
		}
		return out.ID
	}
	a := mkDataset("投放月度销售额", "SELECT month, amount FROM sales WHERE year = :year ORDER BY month")
	b := mkDataset("投放季度销量", "SELECT amount FROM sales WHERE year = :year")
	c := mkDataset("未被引用的数据集", "SELECT month FROM sales WHERE year = :year")

	screen, err := e.screens.Create(ctx, 1, ScreenReq{Name: "投放测试大屏"})
	if err != nil {
		t.Fatalf("创建大屏失败: %v", err)
	}
	_, err = e.widgets.Save(ctx, screen.ID, SaveWidgetsReq{Widgets: []WidgetItem{
		{TempID: "w-a", Type: "line", Name: "月度销售额", W: 600, H: 320,
			DataConfig: datasetConfig(a)},
		{TempID: "w-b", Type: "dataset", Name: "隐藏取数组件", Hidden: true, W: 100, H: 100,
			DataConfig: datasetConfig(b)},
	}})
	if err != nil {
		t.Fatalf("保存组件失败: %v", err)
	}

	published, err := e.screens.ChangeStatus(ctx, screen.ID, entity.ScreenPublished)
	if err != nil {
		t.Fatalf("发布失败: %v", err)
	}
	if published.PublishToken == "" {
		t.Fatal("首次发布必须铸造投放令牌")
	}
	return &publishFixture{
		screenID: screen.ID, code: screen.Code, token: published.PublishToken,
		datasetA: a, datasetB: b, datasetC: c,
	}
}

// datasetConfig 拼一个组件级数据集引用（DOC-04 §5.1 的 dataConfig 形态）。
func datasetConfig(datasetID uint) types.JSONRaw {
	return types.JSONRaw(`{"kind":"dataset","datasetId":` + strconv.FormatUint(uint64(datasetID), 10) + `,"params":{}}`)
}

// flipToken 改掉令牌的最后一个字符，用来构造"错一位"的令牌。
func flipToken(token string) string {
	last := token[len(token)-1]
	if last == 'a' {
		return token[:len(token)-1] + "b"
	}
	return token[:len(token)-1] + "a"
}

func errCodeOf(t *testing.T, err error) string {
	t.Helper()
	if err == nil {
		t.Fatal("期望业务错误，实际成功")
	}
	var be *errcode.BizError
	if !errors.As(err, &be) {
		t.Fatalf("期望 *errcode.BizError，实际 %T: %v", err, err)
	}
	return be.Code.Code
}

// #99：令牌缺失 / 错一位 / 正确令牌三种口径，以及"数字 ID 与 code 等价"。
func TestPublishViewTokenGate(t *testing.T) {
	ctx, env := setupPublish(t)
	f := env.publishFixture(t, ctx)

	if code := errCodeOf(t, viewErr(env.publish.View(ctx, f.code, ""))); code != "B0541" {
		t.Fatalf("缺令牌应 B0541，实际 %s", code)
	}
	if code := errCodeOf(t, viewErr(env.publish.View(ctx, f.code, flipToken(f.token)))); code != "B0541" {
		t.Fatalf("令牌错一位应 B0541，实际 %s", code)
	}
	// B0541 响应里不得包含任何大屏字段。
	var be *errcode.BizError
	_ = errors.As(viewErr(env.publish.View(ctx, f.code, "nope")), &be)
	if be == nil || be.Data != nil {
		t.Fatalf("B0541 不得携带业务数据，实际 %#v", be)
	}

	view, err := env.publish.View(ctx, f.code, f.token)
	if err != nil {
		t.Fatalf("正确令牌应可访问: %v", err)
	}
	if view.ID != f.screenID || len(view.Widgets) != 2 {
		t.Fatalf("投放视图内容不对: id=%d widgets=%d", view.ID, len(view.Widgets))
	}

	// 与 #52（登录态投放视图）逐字段一致。
	baseline, err := env.screens.View(ctx, strconv.FormatUint(uint64(f.screenID), 10))
	if err != nil {
		t.Fatalf("#52 视图失败: %v", err)
	}
	gotJSON, _ := json.Marshal(view)
	wantJSON, _ := json.Marshal(baseline)
	if string(gotJSON) != string(wantJSON) {
		t.Fatalf("#99 与 #52 出参不一致:\n got %s\nwant %s", gotJSON, wantJSON)
	}

	// 数字主键同样可直链（resolveScreen 判别），与 code 等价。
	byID, err := env.publish.View(ctx, strconv.FormatUint(uint64(f.screenID), 10), f.token)
	if err != nil || byID.ID != f.screenID {
		t.Fatalf("数字 ID 直链失败: %v (id=%d)", err, byID.ID)
	}

	// 大屏不存在：code 与数字 ID 都未命中 → B0520。
	if code := errCodeOf(t, viewErr(env.publish.View(ctx, "scr-not-exist", f.token))); code != "B0520" {
		t.Fatalf("未知 code 应 B0520，实际 %s", code)
	}
	if code := errCodeOf(t, viewErr(env.publish.View(ctx, "999999", f.token))); code != "B0520" {
		t.Fatalf("未知数字 ID 应 B0520，实际 %s", code)
	}
}

// 下线 / 回草稿后：同一令牌三端点立即 B0521；重新发布不改令牌。
func TestPublishEndpointsBlockedWhenNotPublished(t *testing.T) {
	ctx, env := setupPublish(t)
	f := env.publishFixture(t, ctx)

	items := []BatchItem{{Key: "a", Dataset: f.datasetA, Params: map[string]any{"year": "2026"}}}

	for _, status := range []string{entity.ScreenOffline, entity.ScreenDraft} {
		if _, err := env.screens.ChangeStatus(ctx, f.screenID, status); err != nil {
			t.Fatalf("置 %s 失败: %v", status, err)
		}
		if code := errCodeOf(t, viewErr(env.publish.View(ctx, f.code, f.token))); code != "B0521" {
			t.Errorf("%s 后 #99 应 B0521，实际 %s", status, code)
		}
		if code := errCodeOf(t, batchErr(env.publish.QueryBatch(ctx, f.code, f.token, items))); code != "B0521" {
			t.Errorf("%s 后 #100 应 B0521，实际 %s", status, code)
		}
		if code := errCodeOf(t, announceErr(env.publish.Announcements(ctx, f.code, f.token))); code != "B0521" {
			t.Errorf("%s 后 #101 应 B0521，实际 %s", status, code)
		}
	}

	// 令牌恒定不变（失效由状态机承担）：重新发布后旧链接立即可用。
	again, err := env.screens.ChangeStatus(ctx, f.screenID, entity.ScreenPublished)
	if err != nil {
		t.Fatalf("重新发布失败: %v", err)
	}
	if again.PublishToken != f.token {
		t.Fatalf("重新发布不得更换令牌: %q → %q", f.token, again.PublishToken)
	}
	if _, err := env.publish.View(ctx, f.code, f.token); err != nil {
		t.Fatalf("重新发布后旧令牌应恢复可用: %v", err)
	}
}

// #100：白名单内数据集有结果、越界项降级为 B0542，同批其它项照常返回；令牌错则整批 B0541。
func TestPublishQueryBatchEnforcesReferencedDatasets(t *testing.T) {
	ctx, env := setupPublish(t)
	f := env.publishFixture(t, ctx)

	// 白名单现场推导：可视组件引用的 A 与 hidden 的 dataset 型组件引用的 B 都在，C 不在。
	allowed, err := env.screens.ReferencedDatasetIDs(ctx, f.screenID)
	if err != nil {
		t.Fatalf("推导白名单失败: %v", err)
	}
	if _, ok := allowed[f.datasetA]; !ok {
		t.Errorf("白名单缺少可视组件引用的数据集 %d", f.datasetA)
	}
	if _, ok := allowed[f.datasetB]; !ok {
		t.Errorf("白名单缺少 hidden dataset 组件引用的数据集 %d", f.datasetB)
	}
	if _, ok := allowed[f.datasetC]; ok {
		t.Errorf("未被引用的数据集 %d 不应进白名单", f.datasetC)
	}

	out, err := env.publish.QueryBatch(ctx, f.code, f.token, []BatchItem{
		{Key: "a", Dataset: f.datasetA, Params: map[string]any{"year": "2026"}},
		{Key: "b", Dataset: f.datasetB, Params: map[string]any{"year": "2026"}},
		{Key: "c", Dataset: f.datasetC, Params: map[string]any{"year": "2026"}},
	})
	if err != nil {
		t.Fatalf("批量取数失败: %v", err)
	}
	resA, ok := out["a"].(*driver.QueryResult)
	if !ok || resA.Total != 12 || len(resA.Rows) != 12 {
		t.Fatalf("引用内数据集应有结果: %#v", out["a"])
	}
	if _, ok := out["b"].(*driver.QueryResult); !ok {
		t.Fatalf("hidden dataset 组件引用的数据集应放行: %#v", out["b"])
	}
	blob, _ := json.Marshal(out["c"])
	if !strings.Contains(string(blob), `"B0542"`) || !strings.Contains(string(blob), `"error"`) {
		t.Fatalf("越界项应降级为 B0542 占位: %s", blob)
	}
	if !strings.Contains(string(blob), "请求的数据集未被该大屏引用") {
		t.Fatalf("越界项口径不对: %s", blob)
	}

	// 令牌错 → 整批 B0541（校验顺序：解析 → 状态 → 令牌），不泄露任何子查询结果。
	code := errCodeOf(t, batchErr(env.publish.QueryBatch(ctx, f.code, f.token+"0", []BatchItem{
		{Key: "a", Dataset: f.datasetA},
	})))
	if code != "B0541" {
		t.Fatalf("令牌错应 B0541，实际 %s", code)
	}
}

// 令牌幂等：首次发布铸造一次（48 位小写十六进制），重复提交 published 不重置。
func TestPublishTokenGeneratedOnceAndStable(t *testing.T) {
	ctx, env := setupPublish(t)

	screen, err := env.screens.Create(ctx, 1, ScreenReq{Name: "令牌幂等屏"})
	if err != nil {
		t.Fatalf("创建大屏失败: %v", err)
	}
	if screen.HasPublishToken {
		t.Fatalf("未发布过的大屏 hasPublishToken 必须为 false")
	}

	first, err := env.screens.Publish(ctx, screen.ID)
	if err != nil {
		t.Fatalf("发布失败: %v", err)
	}
	if len(first.PublishToken) != 48 {
		t.Fatalf("令牌应为 48 位十六进制，实际 %q", first.PublishToken)
	}
	if first.PublishToken != strings.ToLower(first.PublishToken) {
		t.Fatalf("令牌应为小写十六进制，实际 %q", first.PublishToken)
	}
	if _, err := hex.DecodeString(first.PublishToken); err != nil {
		t.Fatalf("令牌不是合法十六进制: %v", err)
	}

	for i := 0; i < 2; i++ {
		again, err := env.screens.ChangeStatus(ctx, screen.ID, entity.ScreenPublished)
		if err != nil {
			t.Fatalf("重复发布失败: %v", err)
		}
		if again.PublishToken != first.PublishToken {
			t.Fatalf("第 %d 次重复发布重置了令牌: %q → %q", i+1, first.PublishToken, again.PublishToken)
		}
	}

	// 详情与列表均不回明文令牌，只回 hasPublishToken（DOC-04 §3.7 可见范围）；
	// 明文仅发布/重置响应返回一次（first 已验证）。
	detail, err := env.screens.Get(ctx, screen.ID)
	if err != nil {
		t.Fatalf("详情失败: %v", err)
	}
	if !detail.HasPublishToken {
		t.Errorf("已发布大屏详情 hasPublishToken 应为 true")
	}
	detailJSON, _ := json.Marshal(detail)
	if strings.Contains(string(detailJSON), first.PublishToken) || strings.Contains(string(detailJSON), "publishToken") {
		t.Errorf("详情 JSON 不应含明文令牌: %s", detailJSON)
	}
	list, err := env.screens.List(ctx, pagex.Page{Page: 1, PageSize: 50}, ScreenQuery{})
	if err != nil {
		t.Fatalf("列表失败: %v", err)
	}
	var found bool
	for _, item := range list.List {
		if item.ID != screen.ID {
			continue
		}
		found = true
		if !item.HasPublishToken {
			t.Errorf("列表项 hasPublishToken 应为 true")
		}
		itemJSON, _ := json.Marshal(item)
		if strings.Contains(string(itemJSON), first.PublishToken) {
			t.Errorf("列表项 JSON 不应含明文令牌: %s", itemJSON)
		}
	}
	if !found {
		t.Fatalf("列表未包含大屏 %d", screen.ID)
	}

	// 另一张屏拿到的是另一枚令牌（真随机）。
	other, err := env.screens.Create(ctx, 1, ScreenReq{Name: "令牌幂等屏-2"})
	if err != nil {
		t.Fatalf("创建第二张大屏失败: %v", err)
	}
	otherResp, err := env.screens.Publish(ctx, other.ID)
	if err != nil {
		t.Fatalf("发布第二张大屏失败: %v", err)
	}
	if otherResp.PublishToken == first.PublishToken {
		t.Fatal("不同大屏不应共享同一枚令牌")
	}
}

// #101：投放页公告的时间窗与定向口径与 #84 一致，且同样先过令牌闸门。
func TestPublishAnnouncementsFollowScreenTargeting(t *testing.T) {
	ctx, env := setupPublish(t)
	f := env.publishFixture(t, ctx)

	other, err := env.screens.Create(ctx, 1, ScreenReq{Name: "另一块屏"})
	if err != nil {
		t.Fatalf("创建大屏失败: %v", err)
	}
	mustAnnounce := func(req AnnouncementPayload) *AnnouncementItem {
		t.Helper()
		item, err := env.announce.Create(ctx, 1, req)
		if err != nil {
			t.Fatalf("创建公告 %s 失败: %v", req.Title, err)
		}
		return item
	}
	mustAnnounce(AnnouncementPayload{Title: "全局通知", Content: "全体可见"})
	mustAnnounce(AnnouncementPayload{
		Title: "定向通知", Content: "只给另一块屏",
		Scope: entity.AnnounceScopeSpecified, ScreenIDs: []uint{other.ID},
	})
	disabled := mustAnnounce(AnnouncementPayload{
		Title: "已停用通知", Content: "不应出现",
		Scope: entity.AnnounceScopeSpecified, ScreenIDs: []uint{f.screenID},
	})
	if err := env.announce.UpdateStatus(ctx, disabled.ID, 0); err != nil {
		t.Fatalf("停用公告失败: %v", err)
	}

	items, err := env.publish.Announcements(ctx, f.code, f.token)
	if err != nil {
		t.Fatalf("#101 公告查询失败: %v", err)
	}
	if len(items) != 1 || items[0].Content != "全体可见" {
		t.Fatalf("公告筛选口径不对: %#v", items)
	}

	if code := errCodeOf(t, announceErr(env.publish.Announcements(ctx, f.code, ""))); code != "B0541" {
		t.Fatalf("公告端点缺令牌应 B0541，实际 %s", code)
	}
}

// 下面三个一元包装只是为了把多返回值调用"折"成单个 error 参数
// （Go 不允许把多返回值调用塞进另一个调用的参数列表里）。
func viewErr(view *ScreenView, err error) error { return err }

func batchErr(results map[string]any, err error) error { return err }

func announceErr(items []ActiveAnnouncementItem, err error) error { return err }
