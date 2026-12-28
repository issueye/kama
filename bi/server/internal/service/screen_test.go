package service_test

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"testing"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/service"
	"bi/internal/testutil"
	adminentity "kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
)

// 全部用例走真库（testutil.OpenSQLite），不用 mock：唯一性、软删、事务回滚都只有真驱动能证明。
func setupScreen(t *testing.T) (context.Context, *service.ScreenService, *service.WidgetService, *gorm.DB) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	screenRepo := repository.NewScreenRepo(db)
	widgetRepo := repository.NewWidgetRepo(db)
	return context.Background(), service.NewScreenService(screenRepo, widgetRepo, repository.NewDatasetRepo(db), repository.NewDataSourceRepo(db), repository.NewUserLookup(db), nil),
		service.NewWidgetService(screenRepo, widgetRepo), db
}

func mustScreen(t *testing.T, ctx context.Context, svc *service.ScreenService, name string) *service.ScreenDetail {
	t.Helper()
	out, err := svc.Create(ctx, 1, service.ScreenReq{Name: name})
	if err != nil {
		t.Fatalf("创建大屏 %s 失败: %v", name, err)
	}
	return out
}

func bizCode(t *testing.T, err error) string {
	t.Helper()
	if err == nil {
		return ""
	}
	var be *errcode.BizError
	if !errors.As(err, &be) {
		t.Fatalf("错误必须是 *errcode.BizError，实际 %T: %v", err, err)
	}
	return be.Code.Code
}

func fieldErrorsOf(t *testing.T, err error) map[string]string {
	t.Helper()
	var be *errcode.BizError
	if !errors.As(err, &be) {
		t.Fatalf("错误必须是 *errcode.BizError，实际 %T: %v", err, err)
	}
	data, ok := be.Data.(service.FieldErrorsData)
	if !ok {
		t.Fatalf("A0100 的 data 应为 service.FieldErrorsData，实际 %#v", be.Data)
	}
	if data.FieldErrors == nil {
		t.Fatalf("A0100 的 data.fieldErrors 不能为空，实际 %#v", data)
	}
	return data.FieldErrors
}

func hasField(fe map[string]string, want string) bool {
	_, ok := fe[want]
	return ok
}

func TestScreenCreateAppliesDefaults(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)

	out, err := svc.Create(ctx, 7, service.ScreenReq{Name: "销售总览"})
	if err != nil {
		t.Fatalf("Create 失败: %v", err)
	}
	if out.Width != 1920 || out.Height != 1080 {
		t.Errorf("画布默认 = %dx%d，期望 1920x1080", out.Width, out.Height)
	}
	if out.FitMode != entity.FitScale || out.Theme != entity.ScreenThemeDark {
		t.Errorf("适配/主题默认 = %s/%s，期望 scale/dark", out.FitMode, out.Theme)
	}
	if out.Status != entity.ScreenDraft {
		t.Errorf("status = %s，新建必须为 draft", out.Status)
	}
	if len(out.Code) != 36 || !strings.Contains(out.Code, "-") {
		t.Errorf("自动生成的 code = %q，期望 36 位标准 UUID 标识", out.Code)
	}
	if out.OwnerID != 7 {
		t.Errorf("ownerId = %d，期望 7", out.OwnerID)
	}
	if out.Widgets == nil {
		t.Error("空组件应序列化成 []，不能是 null")
	}
}

func TestScreenCreateValidation(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)

	cases := []struct {
		name  string
		req   service.ScreenReq
		field string
	}{
		{"缺名称", service.ScreenReq{}, "name"},
		{"超宽画布", service.ScreenReq{Name: "过大", Width: 9000, Height: 1080}, "width"},
		{"过窄画布", service.ScreenReq{Name: "过小", Width: 100, Height: 1080}, "width"},
		{"过矮画布", service.ScreenReq{Name: "过矮", Width: 1920, Height: 200}, "height"},
		{"非法适配", service.ScreenReq{Name: "适配", FitMode: "auto"}, "fitMode"},
		{"非法主题", service.ScreenReq{Name: "主题", Theme: "solarized"}, "theme"},
		{"负刷新", service.ScreenReq{Name: "刷新", RefreshInterval: -1}, "refreshInterval"},
		{"非法编码字符", service.ScreenReq{Name: "编码", Code: "bad code!"}, "code"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := svc.Create(ctx, 1, tc.req)
			if code := bizCode(t, err); code != "A0100" {
				t.Fatalf("错误码 = %q，期望 A0100", code)
			}
			if !hasField(fieldErrorsOf(t, err), tc.field) {
				t.Errorf("fieldErrors 未指明 %s: %+v", tc.field, fieldErrorsOf(t, err))
			}
		})
	}
}

func TestScreenUniqueNameAndCode(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	mustScreen(t, ctx, svc, "重名屏")

	if _, err := svc.Create(ctx, 1, service.ScreenReq{Name: "重名屏"}); bizCode(t, err) != "A0100" {
		t.Errorf("同名创建未被拒绝")
	} else if !hasField(fieldErrorsOf(t, err), "name") {
		t.Errorf("同名错误应落在 name 字段: %+v", fieldErrorsOf(t, err))
	}

	_, err := svc.Create(ctx, 1, service.ScreenReq{Name: "另一个", Code: "taken-code"})
	if err != nil {
		t.Fatalf("首次使用自定义 code 失败: %v", err)
	}
	if _, err := svc.Create(ctx, 1, service.ScreenReq{Name: "再一个", Code: "taken-code"}); bizCode(t, err) != "A0100" {
		t.Errorf("重复 code 创建未被拒绝")
	} else if !hasField(fieldErrorsOf(t, err), "code") {
		t.Errorf("重复 code 应落在 code 字段: %+v", fieldErrorsOf(t, err))
	}
}

// code 是库级唯一且软删不释放：撞索引必须翻译成 A0100，而不是 500。
func TestScreenCodeNotReusableAfterSoftDelete(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	created := mustScreen(t, ctx, svc, "占用编码屏")

	if err := svc.Delete(ctx, created.ID); err != nil {
		t.Fatalf("删除失败: %v", err)
	}
	_, err := svc.Create(ctx, 1, service.ScreenReq{Name: "复用者", Code: created.Code})
	if bizCode(t, err) != "A0100" {
		t.Fatalf("复用已删 code = %q，期望 A0100", bizCode(t, err))
	}
}

func TestScreenUpdateKeepsCodeAndStatus(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	created := mustScreen(t, ctx, svc, "更新前")

	if _, err := svc.Publish(ctx, created.ID); err != nil {
		t.Fatalf("发布失败: %v", err)
	}
	// ScreenReq 没有 Status 字段：更新接口改状态在类型层面就不可能，这里只验证 code 不可篡改。
	out, err := svc.Update(ctx, created.ID, service.ScreenReq{
		Name: "更新后", Code: "hijacked",
		Width: 1280, Height: 720, FitMode: entity.FitWidth, Theme: entity.ScreenThemeLight,
	})
	if err != nil {
		t.Fatalf("Update 失败: %v", err)
	}
	if out.Code != created.Code {
		t.Errorf("code 被改成 %q，期望保持 %q", out.Code, created.Code)
	}
	if out.Status != entity.ScreenPublished {
		t.Errorf("status 被改成 %q，更新接口不得改状态", out.Status)
	}
	if out.Width != 1280 || out.Height != 720 || out.FitMode != entity.FitWidth || out.Theme != entity.ScreenThemeLight {
		t.Errorf("画布字段未生效: %+v", out.ScreenItem)
	}

	if _, err := svc.Update(ctx, 9999, service.ScreenReq{Name: "不存在"}); bizCode(t, err) != "B0520" {
		t.Errorf("更新不存在大屏 = %q，期望 B0520", bizCode(t, err))
	}
}

func TestScreenPublishStateMachineAndView(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	created := mustScreen(t, ctx, svc, "投放屏")

	// 草稿不可投放。
	if _, err := svc.View(ctx, created.Code); bizCode(t, err) != "B0521" {
		t.Errorf("draft 投放 = %q，期望 B0521", bizCode(t, err))
	}

	published, err := svc.Publish(ctx, created.ID)
	if err != nil {
		t.Fatalf("发布失败: %v", err)
	}
	if published.Status != entity.ScreenPublished || published.PublishAt == nil {
		t.Errorf("发布出参 = %+v，期望 published 且带 publishAt", published)
	}
	if published.PreviewPath != "/screen/"+created.Code+"/view" {
		t.Errorf("previewPath = %q（DOC-04 §3.7）", published.PreviewPath)
	}

	view, err := svc.View(ctx, created.Code)
	if err != nil {
		t.Fatalf("发布后按 code 投放失败: %v", err)
	}
	if view.ID != created.ID {
		t.Errorf("按 code 命中 %d，期望 %d", view.ID, created.ID)
	}
	// 按数字 id 也能投放。
	if byID, err := svc.View(ctx, uintStr(created.ID)); err != nil || byID.ID != created.ID {
		t.Errorf("按 id 投放 = (%v, %v)", byID, err)
	}

	off, err := svc.Offline(ctx, created.ID)
	if err != nil {
		t.Fatalf("下线失败: %v", err)
	}
	if off.Status != entity.ScreenOffline || off.PublishAt == nil {
		t.Errorf("下线出参 = %+v，期望 offline 且保留 publishAt", off)
	}
	if _, err := svc.View(ctx, created.Code); bizCode(t, err) != "B0521" {
		t.Errorf("下线后投放 = %q，期望 B0521", bizCode(t, err))
	}

	// offline → published 回到状态机主线。
	if _, err := svc.Publish(ctx, created.ID); err != nil {
		t.Fatalf("重新发布失败: %v", err)
	}
	if _, err := svc.View(ctx, created.Code); err != nil {
		t.Errorf("重新发布后仍不可投放: %v", err)
	}

	if _, err := svc.ChangeStatus(ctx, created.ID, "archived"); bizCode(t, err) != "A0100" {
		t.Errorf("非法状态 = %q，期望 A0100", bizCode(t, err))
	}
	if _, err := svc.Publish(ctx, 4242); bizCode(t, err) != "B0520" {
		t.Errorf("发布不存在的大屏 = %q，期望 B0520", bizCode(t, err))
	}
	if _, err := svc.View(ctx, "no-such-code"); bizCode(t, err) != "B0520" {
		t.Errorf("投放不存在的大屏 = %q，期望 B0520", bizCode(t, err))
	}
}

// 空组件允许发布：DOC-04 §3.7 与 §8 都没有"组件数 ≥1"的门槛，空屏投放是一张白底画布而非错误。
func TestScreenPublishAllowsEmptyWidgets(t *testing.T) {
	ctx, svc, _, _ := setupScreen(t)
	created := mustScreen(t, ctx, svc, "空屏")

	if _, err := svc.Publish(ctx, created.ID); err != nil {
		t.Fatalf("空屏发布被拒绝: %v", err)
	}
	view, err := svc.View(ctx, created.Code)
	if err != nil {
		t.Fatalf("空屏投放失败: %v", err)
	}
	if len(view.Widgets) != 0 {
		t.Errorf("空屏组件数 = %d", len(view.Widgets))
	}
}

func TestScreenViewHidesBackendFields(t *testing.T) {
	ctx, svc, _, db := setupScreen(t)
	created := mustScreen(t, ctx, svc, "隐藏字段")
	if err := db.Model(&entity.BiScreen{}).Where("id = ?", created.ID).
		Updates(map[string]any{"remark": "内部备注", "owner_id": 42}).Error; err != nil {
		t.Fatalf("改后台字段失败: %v", err)
	}
	if _, err := svc.Publish(ctx, created.ID); err != nil {
		t.Fatalf("发布失败: %v", err)
	}

	view, err := svc.View(ctx, created.Code)
	if err != nil {
		t.Fatalf("投放失败: %v", err)
	}
	if view.Name != "隐藏字段" || view.Width != 1920 {
		t.Errorf("投放视图基础信息缺失: %+v", view)
	}
	// 出参序列化后必须根本不存在这些后台字段。
	raw, err := json.Marshal(view)
	if err != nil {
		t.Fatalf("序列化投放视图失败: %v", err)
	}
	body := string(raw)
	for _, leak := range []string{"remark", "ownerId", "ownerName", "status", "publishAt", "createdAt", "updatedAt", "内部备注"} {
		if strings.Contains(body, leak) {
			t.Errorf("投放视图泄漏后台字段 %s: %s", leak, body)
		}
	}
}

func TestScreenDeleteCascadesWidgets(t *testing.T) {
	ctx, svc, wsvc, db := setupScreen(t)
	created := mustScreen(t, ctx, svc, "级联删除")
	if _, err := saveNOK(t, ctx, wsvc, created.ID, 3); err != nil {
		t.Fatalf("保存组件失败: %v", err)
	}

	if err := svc.Delete(ctx, created.ID); err != nil {
		t.Fatalf("删除失败: %v", err)
	}
	if _, err := svc.Get(ctx, created.ID); bizCode(t, err) != "B0520" {
		t.Errorf("删除后详情 = %q，期望 B0520", bizCode(t, err))
	}
	var n int64
	if err := db.Unscoped().Model(&entity.BiScreenWidget{}).Where("screen_id = ?", created.ID).Count(&n).Error; err != nil {
		t.Fatalf("统计组件失败: %v", err)
	}
	if n != 0 {
		t.Errorf("删除大屏后残留 %d 个组件，期望 0（级联物理删）", n)
	}
	var raw int64
	if err := db.Unscoped().Model(&entity.BiScreen{}).Where("id = ?", created.ID).Count(&raw).Error; err != nil {
		t.Fatalf("统计大屏失败: %v", err)
	}
	if raw != 1 {
		t.Errorf("大屏应软删保留物理行，实际 %d 行", raw)
	}
	if err := svc.Delete(ctx, created.ID); bizCode(t, err) != "B0520" {
		t.Errorf("重复删除 = %q，期望 B0520", bizCode(t, err))
	}
}

func TestScreenCopyCarriesWidgetsAndResetsState(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	created := mustScreen(t, ctx, svc, "被复制")
	if _, err := saveNOK(t, ctx, wsvc, created.ID, 4); err != nil {
		t.Fatalf("保存组件失败: %v", err)
	}
	srcPub, err := svc.Publish(ctx, created.ID)
	if err != nil {
		t.Fatalf("发布失败: %v", err)
	}
	src, err := svc.Get(ctx, created.ID)
	if err != nil {
		t.Fatalf("取源屏失败: %v", err)
	}

	dup, err := svc.Copy(ctx, src.ID, 9, "tester", "127.0.0.1")
	if err != nil {
		t.Fatalf("Copy 失败: %v", err)
	}
	if dup.Name != "被复制副本" {
		t.Errorf("副本名称 = %q，期望 被复制副本", dup.Name)
	}
	if dup.Code == src.Code {
		t.Errorf("副本 code 与源相同: %s", dup.Code)
	}
	if dup.Status != entity.ScreenDraft || dup.PublishAt != nil {
		t.Errorf("副本状态 = %+v，期望 draft 且不继承 publishAt", dup.ScreenItem)
	}
	if srcPub.PublishToken == "" || !src.HasPublishToken {
		t.Fatalf("源屏发布后应有投放令牌")
	}
	if dup.HasPublishToken {
		t.Errorf("副本不应继承投放令牌")
	}
	dupPub, err := svc.Publish(ctx, dup.ID)
	if err != nil {
		t.Fatalf("发布副本失败: %v", err)
	}
	if dupPub.PublishToken == "" || dupPub.PublishToken == srcPub.PublishToken {
		t.Errorf("副本发布应铸新令牌，实际 %q（源 %q）", dupPub.PublishToken, srcPub.PublishToken)
	}
	if dup.WidgetCount != 4 || len(dup.Widgets) != 4 {
		t.Fatalf("副本组件数 = %d/%d，期望 4", dup.WidgetCount, len(dup.Widgets))
	}
	for i := range dup.Widgets {
		if dup.Widgets[i].Z != i+1 {
			t.Errorf("副本 z = %v，期望按顺序归一化", dup.Widgets[i].Z)
		}
		if dup.Widgets[i].ScreenID != dup.ID {
			t.Errorf("副本组件 screenId = %d，期望 %d", dup.Widgets[i].ScreenID, dup.ID)
		}
		if dup.Widgets[i].Option.String() != src.Widgets[i].Option.String() {
			t.Errorf("副本 option 未原样复制: %s vs %s", dup.Widgets[i].Option, src.Widgets[i].Option)
		}
	}
	// 源屏不受影响。
	if again, _ := svc.Get(ctx, src.ID); len(again.Widgets) != 4 || again.Status != entity.ScreenPublished {
		t.Errorf("源屏被改动: %+v", again.ScreenItem)
	}
	// 名称唯一：第二次复制自动加序号。
	dup2, err := svc.Copy(ctx, src.ID, 9, "tester", "127.0.0.1")
	if err != nil {
		t.Fatalf("第二次复制失败: %v", err)
	}
	if dup2.Name != "被复制副本2" {
		t.Errorf("第二次复制名称 = %q，期望 被复制副本2", dup2.Name)
	}
	if _, err := svc.Copy(ctx, 4242, 9, "tester", "127.0.0.1"); bizCode(t, err) != "B0520" {
		t.Errorf("复制不存在的大屏 = %q，期望 B0520", bizCode(t, err))
	}
}

func TestScreenListCarriesWidgetCountAndFilters(t *testing.T) {
	ctx, svc, wsvc, _ := setupScreen(t)
	a := mustScreen(t, ctx, svc, "列表甲")
	b := mustScreen(t, ctx, svc, "列表乙")
	mustScreen(t, ctx, svc, "列表丙")
	if _, err := saveNOK(t, ctx, wsvc, a.ID, 2); err != nil {
		t.Fatalf("保存组件失败: %v", err)
	}
	if _, err := svc.Publish(ctx, b.ID); err != nil {
		t.Fatalf("发布失败: %v", err)
	}

	page, err := svc.List(ctx, pagex.Page{Page: 1, PageSize: 20}, service.ScreenQuery{})
	if err != nil {
		t.Fatalf("List 失败: %v", err)
	}
	if page.Total != 3 || len(page.List) != 3 {
		t.Fatalf("列表 = %d/%d，期望 3/3", len(page.List), page.Total)
	}
	counts := map[uint]int64{}
	for _, item := range page.List {
		// DOC-04 §3.7：列表项不含 widgets。
		if raw, err := json.Marshal(item); err != nil {
			t.Fatalf("序列化列表项失败: %v", err)
		} else if strings.Contains(string(raw), `"widgets"`) {
			t.Errorf("列表项带了 widgets: %s", raw)
		}
		counts[item.ID] = item.WidgetCount
	}
	if counts[a.ID] != 2 || counts[b.ID] != 0 {
		t.Errorf("widgetCount = %v，期望 %d→2 %d→0", counts, a.ID, b.ID)
	}

	online, err := svc.List(ctx, pagex.Page{}, service.ScreenQuery{Status: entity.ScreenPublished})
	if err != nil {
		t.Fatalf("按状态筛选失败: %v", err)
	}
	if online.Total != 1 || online.List[0].ID != b.ID {
		t.Errorf("published 筛选 = %+v", online.List)
	}

	cats, err := svc.Categories(ctx)
	if err != nil || len(cats) != 0 {
		t.Errorf("未填类别时下拉 = (%v, %v)，期望空", cats, err)
	}
}

// DOC-04 §3.7 要求列表与详情都带 ownerName。归属人被删时留空而不是报错：
// 大屏列表可用性不该依赖一个展示字段查得到查不到。
func TestScreenOwnerNameResolved(t *testing.T) {
	ctx, svc, _, db := setupScreen(t)

	// 账号表由框架 RBAC 接管（adminserver/model/entity.SysUser），这里直接落库造数：
	// carol 有昵称，dave 刻意留空以验证「昵称为空回落用户名」。
	nick := &adminentity.SysUser{Username: "carol", Password: "x", Nickname: "数据-卡罗", Status: adminentity.StatusEnabled}
	bare := &adminentity.SysUser{Username: "dave", Password: "x", Status: adminentity.StatusEnabled}
	for _, u := range []*adminentity.SysUser{nick, bare} {
		if err := db.Create(u).Error; err != nil {
			t.Fatalf("建用户 %s 失败: %v", u.Username, err)
		}
	}

	withNick, err := svc.Create(ctx, nick.ID, service.ScreenReq{Name: "归属甲"})
	if err != nil {
		t.Fatalf("Create 失败: %v", err)
	}
	if _, err := svc.Create(ctx, bare.ID, service.ScreenReq{Name: "归属乙"}); err != nil {
		t.Fatalf("Create 失败: %v", err)
	}
	ghost, err := svc.Create(ctx, 999999, service.ScreenReq{Name: "归属丙"})
	if err != nil {
		t.Fatalf("Create 失败: %v", err)
	}

	if withNick.OwnerName != "数据-卡罗" {
		t.Errorf("详情 ownerName = %q，期望昵称", withNick.OwnerName)
	}
	got, err := svc.Get(ctx, bare.ID)
	if err != nil {
		t.Fatalf("Get 失败: %v", err)
	}
	if got.OwnerName != "dave" {
		t.Errorf("昵称为空时 ownerName = %q，期望回落用户名", got.OwnerName)
	}
	if ghost.OwnerName != "" {
		t.Errorf("归属人不存在时 ownerName = %q，期望空", ghost.OwnerName)
	}

	page, err := svc.List(ctx, pagex.Page{Page: 1, PageSize: 20}, service.ScreenQuery{})
	if err != nil {
		t.Fatalf("List 失败: %v", err)
	}
	names := map[uint]string{}
	for _, item := range page.List {
		names[item.ID] = item.OwnerName
	}
	if names[withNick.ID] != "数据-卡罗" || names[bare.ID] != "dave" || names[ghost.ID] != "" {
		t.Errorf("列表 ownerName = %v，期望逐条解析正确", names)
	}
}

func uintStr(n uint) string {
	return strconv.FormatUint(uint64(n), 10)
}
