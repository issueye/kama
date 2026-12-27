package http_test

import (
	"net/http"
	"testing"

	"bi/internal/apptest"
)

// 只读访客（viewer：只有 bi:screen:view）打开投放页时需要取数，但没有 bi:dataset:query。
// 历史缺口：viewer 取数必然 403/A0301，投放页图表全空（与 DOC-01 场景 C 的验收口径冲突）。
// 本用例锁定修复后的口径（DOC-04 §3.1 #39/#40）：
//   - 只有 bi:screen:view 的账号：范围收敛到「已发布大屏实际引用的数据集」，越界项 B0542；
//   - 持有 bi:dataset:query 的账号（数据开发/管理员）：完全不受限。
//
// 夹具走公开接口造（建屏 → 挂取数组件 → 发布），范围中间件的输入因此是真实业务数据；
// 取数数据集用种子里的「区域销售排名」（无入参）与「品类占比」（无入参），避免依赖列表排序。

// datasetIDsByName 读数据集列表并按名称索引主键，避免写死种子自增 ID。
func datasetIDsByName(t *testing.T, app *apptest.App, token apptest.Token) map[string]uint {
	t.Helper()

	resp := app.Do(http.MethodGet, "/api/datasets?page=1&pageSize=100", nil, token)
	if resp.Status != http.StatusOK {
		t.Fatalf("数据集列表失败: status=%d body=%s", resp.Status, resp.Body)
	}
	var data struct {
		List []struct {
			ID   uint   `json:"id"`
			Name string `json:"name"`
		} `json:"list"`
	}
	resp.Decode(t, &data)

	out := make(map[string]uint, len(data.List))
	for _, item := range data.List {
		out[item.Name] = item.ID
	}
	return out
}

func TestDatasetQueryScopeForViewerOnly(t *testing.T) {
	app := apptest.NewApp(t, true)
	closeBizPools(t, app) // 取数会打开种子演示库，用例结束前释放
	app.IssueLicense(unlimitedQuotas(), nil)

	admin := app.Login("admin", "Admin@123")
	dev := app.Login("dev", "Dev@123")
	viewer := app.Login("viewer", "Viewer@123")

	// 两个种子数据集：一个挂到已发布大屏（屏内），另一个保持未被引用（屏外）。
	ids := datasetIDsByName(t, app, admin)
	inScope, okIn := ids["区域销售排名"]
	outOfScope, okOut := ids["品类占比"]
	if !okIn || !okOut {
		t.Fatalf("种子数据集缺失（需要「区域销售排名」与「品类占比」）: %v", ids)
	}

	// 造一台已发布大屏，只引用 inScope。
	resp := app.Do(http.MethodPost, "/api/screens",
		map[string]any{"name": "范围校验屏", "width": 1920, "height": 1080}, admin)
	if resp.Status != http.StatusCreated {
		t.Fatalf("创建大屏失败: status=%d body=%s", resp.Status, resp.Body)
	}
	var created struct {
		ID uint `json:"id"`
	}
	resp.Decode(t, &created)

	resp = app.Do(http.MethodPost, "/api/screens/"+itoa(created.ID)+"/widgets", map[string]any{
		"type": "stat", "name": "取数组件", "x": 0, "y": 0, "w": 400, "h": 200,
		"option":     map[string]any{},
		"dataConfig": map[string]any{"kind": "dataset", "datasetId": inScope, "params": map[string]any{}},
	}, admin)
	if resp.Status != http.StatusCreated {
		t.Fatalf("挂载组件失败: status=%d body=%s", resp.Status, resp.Body)
	}
	resp = app.Do(http.MethodPut, "/api/screens/"+itoa(created.ID)+"/status",
		map[string]string{"status": "published"}, admin)
	if resp.Status != http.StatusOK {
		t.Fatalf("发布大屏失败: status=%d body=%s", resp.Status, resp.Body)
	}

	batch := func(token apptest.Token, datasetID uint) apptest.Response {
		t.Helper()
		return app.Do(http.MethodPost, "/api/datasets/query/batch", map[string]any{
			"queries": []any{map[string]any{"key": "k", "datasetId": datasetID, "params": map[string]any{}, "limit": 10}},
		}, token)
	}
	itemOf := func(resp apptest.Response) map[string]any {
		t.Helper()
		var data struct {
			Results map[string]map[string]any `json:"results"`
		}
		resp.Decode(t, &data)
		return data.Results["k"]
	}

	// 1) viewer + 屏内数据集：放行且返回结果（不再 403 A0301）。
	resp = batch(viewer, inScope)
	item := itemOf(resp)
	if resp.Status != http.StatusOK || item == nil {
		t.Fatalf("viewer 取屏内数据集应放行: status=%d body=%s", resp.Status, resp.Body)
	}
	if _, hasErr := item["error"]; hasErr {
		t.Errorf("viewer 取屏内数据集被拒: %v", item["error"])
	}
	if rows, _ := item["rows"].([]any); len(rows) == 0 {
		t.Errorf("viewer 取屏内数据集应有结果行: %v", item)
	}

	// 2) viewer + 屏外数据集：逐项 B0542（范围拒绝，而不是 403 整批失败）。
	resp = batch(viewer, outOfScope)
	item = itemOf(resp)
	if resp.Status != http.StatusOK {
		t.Fatalf("越界项应作为逐项错误返回而非整批失败: status=%d body=%s", resp.Status, resp.Body)
	}
	errObj, _ := item["error"].(map[string]any)
	if errObj == nil || errObj["code"] != "B0542" {
		t.Errorf("viewer 取屏外数据集的错误码 = %v, 期望 B0542", item)
	}

	// 3) 数据开发（持有 bi:dataset:query）：完全不受限。
	resp = batch(dev, outOfScope)
	item = itemOf(resp)
	if resp.Status != http.StatusOK || item == nil {
		t.Fatalf("dev 取数失败: status=%d body=%s", resp.Status, resp.Body)
	}
	if _, hasErr := item["error"]; hasErr {
		t.Errorf("dev 取屏外数据集被误拦: %v", item["error"])
	}

	// 4) 单条取数（/datasets/{id}/query）同样按范围收敛。
	resp = app.Do(http.MethodPost, "/api/datasets/"+itoa(outOfScope)+"/query", map[string]any{}, viewer)
	if resp.Status != http.StatusForbidden {
		t.Errorf("viewer 单条取屏外数据集应 403, 实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0542")

	resp = app.Do(http.MethodPost, "/api/datasets/"+itoa(inScope)+"/query", map[string]any{}, viewer)
	if resp.Status != http.StatusOK {
		t.Errorf("viewer 单条取屏内数据集应放行: status=%d body=%s", resp.Status, resp.Body)
	}

	// 5) 空 queries 属于参数错误：在范围收敛之前就应被 handler 拦掉（A0100）。
	resp = app.Do(http.MethodPost, "/api/datasets/query/batch",
		map[string]any{"queries": []any{}}, viewer)
	if resp.Status != http.StatusBadRequest {
		t.Errorf("viewer 提交空 queries 应 400, 实际 %d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "A0100")

	// 6) 空白名单（该屏下线后没有任何已发布大屏引用数据集）：整批逐项 B0542，绝不退化成放行。
	resp = app.Do(http.MethodPut, "/api/screens/"+itoa(created.ID)+"/status",
		map[string]string{"status": "offline"}, admin)
	if resp.Status != http.StatusOK {
		t.Fatalf("下线大屏失败: status=%d body=%s", resp.Status, resp.Body)
	}
	resp = app.Do(http.MethodPost, "/api/datasets/query/batch", map[string]any{
		"queries": []any{
			map[string]any{"key": "a", "datasetId": inScope, "params": map[string]any{}},
			map[string]any{"key": "b", "datasetId": inScope, "params": map[string]any{}},
		},
	}, viewer)
	if resp.Status != http.StatusOK {
		t.Fatalf("空白名单应逐项降级而非整批失败: status=%d body=%s", resp.Status, resp.Body)
	}
	var data struct {
		Results map[string]map[string]any `json:"results"`
	}
	resp.Decode(t, &data)
	for _, key := range []string{"a", "b"} {
		item := data.Results[key]
		errObj, _ := item["error"].(map[string]any)
		if errObj == nil || errObj["code"] != "B0542" {
			t.Errorf("空白名单下 %s 项 = %v, 期望 B0542", key, item)
		}
	}
}
