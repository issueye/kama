package http_test

import (
	"net/http"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"

	"bi/internal/apptest"
	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/transport/http/middleware"
)

// 免登录投放通道（DOC-04 §3.19 #99~#101）的路由级回归：
//  1. 命名空间不挂 auth/perm、且在 License 白名单内：不带 Authorization、也不导入授权就能用；
//  2. 失败口径严格按 解析(B0520) → 状态(B0521) → 令牌(B0541) 顺序；
//  3. #99 出参与 #52 逐字段一致；#100 只放行该屏组件引用的数据集，越界项降级 B0542；
//  4. License 门禁白名单含 "/api/publish/"，但绝不放开 "/api/screens/"。
//
// 与迁移前的差异：不再自建 do 容器（旧用例靠"容器里没有 LicenseService → 授权门禁整体降级"），
// 而是用 apptest 的完整应用 + 直插夹具；无授权这一点现在是**真断言**（见第一个用例）。

// publishRouteToken 是夹具里写死的投放令牌（48 位小写十六进制）。
const publishRouteToken = "abcdef0123456789abcdef0123456789abcdef0123456789"

// publishViewKeys 是 #99 投放视图的字段集合（与 #52 GET /api/screens/{id}/view 逐字段一致）。
var publishViewKeys = []string{
	"id", "name", "width", "height", "bgColor", "bgImage", "fitMode", "theme", "refreshInterval", "widgets",
}

// demoPublishToken 从库里读种子演示大屏的投放令牌（种子现场随机铸造，源码里没有常量）。
func demoPublishToken(t *testing.T, app *apptest.App) (code, token string) {
	t.Helper()

	var screen entity.BiScreen
	if err := app.App.DB().Where("code = ?", "demo-overview").First(&screen).Error; err != nil {
		t.Fatalf("读取种子演示大屏失败: %v", err)
	}
	if screen.PublishToken == "" {
		t.Fatal("种子演示大屏缺少投放令牌")
	}
	return screen.Code, screen.PublishToken
}

// assertPublishViewKeys 断言投放视图的出参字段集合与 #52 完全一致（键集合相等，不多不少）。
func assertPublishViewKeys(t *testing.T, resp apptest.Response) map[string]any {
	t.Helper()

	var data map[string]any
	resp.Decode(t, &data)
	got := make([]string, 0, len(data))
	for k := range data {
		got = append(got, k)
	}
	slices.Sort(got)
	want := slices.Clone(publishViewKeys)
	slices.Sort(want)
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("#99 出参字段与 #52 不一致: %v", got)
	}
	return data
}

// TestPublishChannelIsAnonymousAndLicenseFree 锁定白名单语义：**不导入任何授权**、
// 不带任何令牌头，投放三端点照常可用；而非白名单的 /api/screens 同环境下被授权门禁拦下。
func TestPublishChannelIsAnonymousAndLicenseFree(t *testing.T) {
	app := apptest.NewApp(t, true) // 刻意不 IssueLicense

	code, token := demoPublishToken(t, app)

	// 1) 匿名 + 无授权：投放视图可用，出参与 #52 逐字段一致。
	resp := app.Do(http.MethodGet, "/api/publish/screens/"+code+"/view?token="+token, nil, "").OK(t)
	if resp.Status != http.StatusOK {
		t.Fatalf("匿名投放视图应 200，实际 %d body=%s", resp.Status, resp.Body)
	}
	data := assertPublishViewKeys(t, resp)
	if widgets, _ := data["widgets"].([]any); len(widgets) == 0 {
		t.Errorf("投放视图应带组件列表: %v", data["widgets"])
	}

	// 2) 匿名 + 无授权：投放页公告可用（种子无启用公告，items 为空数组而非 null）。
	resp = app.Do(http.MethodGet, "/api/publish/screens/"+code+"/announcements?token="+token, nil, "").OK(t)
	var ann struct {
		Items []any `json:"items"`
	}
	resp.Decode(t, &ann)
	if ann.Items == nil {
		t.Errorf("items 应为数组（可为空），实际 %s", resp.Data)
	}

	// 3) 匿名 + 无授权：批量取数可用；演示大屏组件全是静态载荷，因此任何数据集都应 B0542。
	resp = app.Do(http.MethodPost, "/api/publish/screens/"+code+"/query/batch", map[string]any{
		"token":   token,
		"queries": []map[string]any{{"key": "w1", "datasetId": 1, "limit": 10}},
	}, "")
	if resp.Status != http.StatusOK {
		t.Fatalf("#100 应 200，实际 %d body=%s", resp.Status, resp.Body)
	}
	var batch struct {
		Results map[string]map[string]any `json:"results"`
	}
	resp.Decode(t, &batch)
	if errObj, _ := batch.Results["w1"]["error"].(map[string]any); errObj == nil || errObj["code"] != "B0542" {
		t.Errorf("未被演示大屏引用的数据集应降级 B0542: %v", batch.Results["w1"])
	}

	// 4) 对照组：非白名单接口在无授权下被门禁拦下（证明上面的放行来自白名单，而不是门禁失效）。
	resp = app.Do(http.MethodGet, "/api/screens?page=1&pageSize=1", nil, "")
	if resp.Status != http.StatusForbidden {
		t.Fatalf("无授权访问大屏列表应被授权门禁拦下，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0520")
}

// publishRouteFixture 是夹具主键集合。
type publishRouteFixture struct {
	screenID     uint
	code         string
	referenced   uint
	unreferenced uint
}

// seedPublishRoute 直接造行：一张 published 大屏（1 个引用数据集的组件）+ 2 个数据集 + 1 条启用公告。
// 直插 DB 而不是走接口，是为了让「无授权环境下投放通道可用」这条断言不受授权/配额影响。
func seedPublishRoute(t *testing.T, app *apptest.App) *publishRouteFixture {
	t.Helper()
	db := app.App.DB()

	bizPath := filepath.Join(t.TempDir(), "biz.db")
	biz, err := gorm.Open(sqlite.Open(bizPath), &gorm.Config{Logger: gormlogger.Default.LogMode(gormlogger.Silent)})
	if err != nil {
		t.Fatalf("建业务库失败: %v", err)
	}
	if err := biz.Exec("CREATE TABLE sales (month TEXT, amount REAL)").Error; err != nil {
		t.Fatalf("建业务表失败: %v", err)
	}
	for i := 1; i <= 3; i++ {
		if err := biz.Exec("INSERT INTO sales VALUES (?, ?)", "2026-0"+strconv.Itoa(i), float64(i)*100).Error; err != nil {
			t.Fatalf("造业务数据失败: %v", err)
		}
	}
	if sqlDB, e := biz.DB(); e == nil {
		_ = sqlDB.Close()
	}

	ds := &entity.BiDataSource{
		Name: "投放路由业务库", Type: entity.DSSqlite, FilePath: bizPath,
		Status: entity.StatusEnabled, CreatorID: entity.SuperAdminID,
	}
	if err := db.Create(ds).Error; err != nil {
		t.Fatalf("写入数据源失败: %v", err)
	}
	mkDataset := func(name, sqlText string) uint {
		row := &entity.BiDataSet{
			Name: name, DataSourceID: ds.ID, SQLText: sqlText,
			ParamsJSON: types.JSONRaw(`[]`),
			FieldsJSON: types.JSONRaw(`[{"name":"month","dataType":"STRING"},{"name":"amount","dataType":"NUMBER"}]`),
			Status:     entity.StatusEnabled, CreatorID: entity.SuperAdminID,
		}
		if err := db.Create(row).Error; err != nil {
			t.Fatalf("写入数据集 %s 失败: %v", name, err)
		}
		return row.ID
	}
	referenced := mkDataset("路由引用数据集", "SELECT month, amount FROM sales")
	unreferenced := mkDataset("路由未引用数据集", "SELECT amount FROM sales")

	publishedAt := time.Now().UTC()
	screen := &entity.BiScreen{
		Name: "投放路由大屏", Code: "pub-route-screen",
		Width: 1920, Height: 1080, FitMode: entity.FitScale, Theme: entity.ScreenThemeDark,
		Status: entity.ScreenPublished, PublishAt: &publishedAt, PublishToken: publishRouteToken,
		OwnerID: entity.SuperAdminID,
	}
	if err := db.Create(screen).Error; err != nil {
		t.Fatalf("写入大屏失败: %v", err)
	}
	widget := &entity.BiScreenWidget{
		ScreenID: screen.ID, Type: "line", Name: "月度销售额",
		X: 0, Y: 0, W: 600, H: 320, Z: 1,
		OptionJSON:     types.JSONRaw(`{}`),
		DataConfigJSON: types.JSONRaw(`{"kind":"dataset","datasetId":` + strconv.FormatUint(uint64(referenced), 10) + `}`),
	}
	if err := db.Create(widget).Error; err != nil {
		t.Fatalf("写入组件失败: %v", err)
	}
	announce := &entity.BiAnnouncement{
		Title: "路由级公告", Content: "投放路由公告内容", Scope: entity.AnnounceScopeAll,
		BgColor: "#12325E", TextColor: "#E6EDF7", FontSize: 14, Speed: 20,
		Position: entity.AnnouncePositionTop, Status: entity.StatusEnabled,
	}
	if err := db.Create(announce).Error; err != nil {
		t.Fatalf("写入公告失败: %v", err)
	}

	return &publishRouteFixture{
		screenID: screen.ID, code: screen.Code,
		referenced: referenced, unreferenced: unreferenced,
	}
}

func TestPublishRoutesTokenAndDataScope(t *testing.T) {
	app := apptest.NewApp(t, true)
	closeBizPools(t, app) // 取数会打开夹具里的业务库，用例结束前释放
	f := seedPublishRoute(t, app)

	viewPath := "/api/publish/screens/" + f.code + "/view"
	batchPath := "/api/publish/screens/" + f.code + "/query/batch"
	announcePath := "/api/publish/screens/" + f.code + "/announcements"

	// 缺令牌：403 B0541（而不是 401 A0200 —— 该命名空间不挂 auth）。
	resp := app.Do(http.MethodGet, viewPath, nil, "")
	if resp.Status != http.StatusForbidden {
		t.Fatalf("缺令牌应 403，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0541")
	if data := strings.TrimSpace(string(resp.Data)); data != "" && data != "null" {
		t.Fatalf("B0541 不得回传任何大屏字段: %s", resp.Data)
	}
	if strings.Contains(resp.Body, "投放路由大屏") {
		t.Fatalf("B0541 响应泄露了大屏信息: %s", resp.Body)
	}

	// 令牌错一位：403 B0541。
	resp = app.Do(http.MethodGet, viewPath+"?token="+publishRouteToken[:47]+"0", nil, "")
	if resp.Status != http.StatusForbidden {
		t.Fatalf("令牌错一位应 403，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0541")

	// 未知 code：404 B0520。
	resp = app.Do(http.MethodGet, "/api/publish/screens/not-exist/view?token="+publishRouteToken, nil, "")
	if resp.Status != http.StatusNotFound {
		t.Fatalf("未知 code 应 404，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0520")

	// 正确令牌：200，且出参与 #52 逐字段一致（键集合完全相同）。
	resp = app.Do(http.MethodGet, viewPath+"?token="+publishRouteToken, nil, "").OK(t)
	data := assertPublishViewKeys(t, resp)
	if widgets, _ := data["widgets"].([]any); len(widgets) != 1 {
		t.Fatalf("投放视图应带 1 个组件: %v", data["widgets"])
	}

	// #100：引用内的数据集有结果，未引用的降级 B0542，同批其它项照常返回。
	resp = app.Do(http.MethodPost, batchPath, map[string]any{
		"token": publishRouteToken,
		"queries": []map[string]any{
			{"key": "w1", "datasetId": f.referenced, "limit": 50},
			{"key": "w2", "datasetId": f.unreferenced, "limit": 50},
		},
	}, "")
	if resp.Status != http.StatusOK {
		t.Fatalf("#100 应 200，实际 %d body=%s", resp.Status, resp.Body)
	}
	var batch struct {
		Results map[string]map[string]any `json:"results"`
	}
	resp.Decode(t, &batch)
	first := batch.Results["w1"]
	if first == nil || first["error"] != nil {
		t.Fatalf("引用内数据集应有结果: %v", batch.Results["w1"])
	}
	if rows, _ := first["rows"].([]any); len(rows) != 3 {
		t.Fatalf("引用内数据集行数不对: %v", first["rows"])
	}
	errObj, _ := batch.Results["w2"]["error"].(map[string]any)
	if errObj == nil || errObj["code"] != "B0542" {
		t.Fatalf("未引用数据集应降级 B0542: %v", batch.Results["w2"])
	}
	if errObj["message"] != "请求的数据集未被该大屏引用" {
		t.Fatalf("B0542 文案不对: %v", errObj)
	}

	// #100 令牌错：403 B0541。
	resp = app.Do(http.MethodPost, batchPath, map[string]any{
		"token": "deadbeef", "queries": []map[string]any{{"key": "w1", "datasetId": f.referenced}},
	}, "")
	if resp.Status != http.StatusForbidden {
		t.Fatalf("#100 令牌错应 403，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0541")

	// #100 长度越界：A0100（沿用 #40）。
	tooMany := make([]map[string]any, 0, 201)
	for i := 0; i < 201; i++ {
		tooMany = append(tooMany, map[string]any{"key": "k" + strconv.Itoa(i), "datasetId": f.referenced})
	}
	resp = app.Do(http.MethodPost, batchPath, map[string]any{"token": publishRouteToken, "queries": tooMany}, "")
	if resp.Status != http.StatusBadRequest {
		t.Fatalf("queries 超 200 应 400，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "A0100")

	// #101：与 #84 同语义（启用 + scope=all 命中）。
	resp = app.Do(http.MethodGet, announcePath+"?token="+publishRouteToken, nil, "").OK(t)
	var ann struct {
		Items []map[string]any `json:"items"`
	}
	resp.Decode(t, &ann)
	if len(ann.Items) != 1 {
		t.Fatalf("#101 应回 1 条公告: %s", resp.Data)
	}
	resp = app.Do(http.MethodGet, announcePath, nil, "")
	if resp.Status != http.StatusForbidden {
		t.Fatalf("#101 缺令牌应 403，实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0541")

	// 下线后三端点立即不可访问（同一令牌）。
	if err := app.App.DB().Model(&entity.BiScreen{}).Where("id = ?", f.screenID).
		Update("status", entity.ScreenOffline).Error; err != nil {
		t.Fatalf("下线失败: %v", err)
	}
	for _, tc := range []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, viewPath + "?token=" + publishRouteToken, nil},
		{http.MethodPost, batchPath, map[string]any{"token": publishRouteToken,
			"queries": []map[string]any{{"key": "w1", "datasetId": f.referenced}}}},
		{http.MethodGet, announcePath + "?token=" + publishRouteToken, nil},
	} {
		resp = app.Do(tc.method, tc.path, tc.body, "")
		if resp.Status != http.StatusForbidden {
			t.Errorf("下线后 %s %s 应 403，实际 %d body=%s", tc.method, tc.path, resp.Status, resp.Body)
		}
		resp.FailWith(t, "B0521")
	}
}

// License 门禁白名单必须只放开投放前缀：未授权环境下投放页可开，但绝不能顺带放开全部大屏接口。
func TestLicenseWhitelistCoversPublishOnly(t *testing.T) {
	whitelisted := func(path string) bool {
		for _, prefix := range middleware.LicenseWhitelist {
			if strings.HasPrefix(path, prefix) {
				return true
			}
		}
		return false
	}

	if !whitelisted("/api/publish/screens/demo-overview/view") {
		t.Fatalf("投放通道必须在 License 白名单内，当前白名单: %v", middleware.LicenseWhitelist)
	}
	for _, path := range []string{
		"/api/screens", "/api/screens/1", "/api/screens/1/view", "/api/screens/1/status",
		"/api/screens/1/widgets", "/api/screens/import",
	} {
		if whitelisted(path) {
			t.Errorf("大屏后台接口 %s 不得进 License 白名单", path)
		}
	}
}
