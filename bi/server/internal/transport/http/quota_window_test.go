package http_test

import (
	"net/http"
	"testing"

	"bi/internal/apptest"
)

// 展示侧配额的端到端回归：列表条数必须与授权数量一致。
//
// 场景来自真实的降级路径——客户先按大配额把数据建满，之后换成小配额授权（或授权到期后续小配额），
// 库内已有的数据不会消失，但**超出的部分不能再展示**：total 与 list 都要收敛到授权上限。
// 与 quota_gate_test.go 的分工：那个文件管"写不进"，这个文件管"看不着"。
//
// 断言口径与迁移前一致（quota.ClipPage 的语义未变），差别只在授权导入方式：
// 旧用例自签授权 + 自建容器，现在统一走 apptest.IssueLicense 的公开接口。

// listCounts 读分页列表，返回 (total, len(list))，顺带断言 HTTP 200。
func listCounts(t *testing.T, app *apptest.App, path string, token apptest.Token) (int64, int) {
	t.Helper()

	resp := app.Do(http.MethodGet, path, nil, token)
	if resp.Status != http.StatusOK {
		t.Fatalf("读取 %s 失败: status=%d body=%s", path, resp.Status, resp.Body)
	}
	var data struct {
		Total int64 `json:"total"`
		List  []any `json:"list"`
	}
	resp.Decode(t, &data)
	return data.Total, len(data.List)
}

// quotaLimitOf 读列表结果里的裁剪标记 quotaLimit（前端提示"已按授权上限显示前 N 条"的依据）：
// 返回 (值, 字段是否存在)——"未裁剪"必须是**字段缺失**，不能是 0。
func quotaLimitOf(t *testing.T, app *apptest.App, path string, token apptest.Token) (int, bool) {
	t.Helper()

	resp := app.Do(http.MethodGet, path, nil, token)
	if resp.Status != http.StatusOK {
		t.Fatalf("读取 %s 失败: status=%d body=%s", path, resp.Status, resp.Body)
	}
	var data map[string]any
	resp.Decode(t, &data)
	raw, present := data["quotaLimit"].(float64)
	return int(raw), present
}

// TestQuotaWindowClipsListToLicense 覆盖：裁剪生效、越界页为空、未超上限不动、创建门禁不回归。
func TestQuotaWindowClipsListToLicense(t *testing.T) {
	app := apptest.NewApp(t, true)

	// 1. 大配额授权下建满数据：种子 1 个演示大屏 + 直建 2 个 = 库内 3 个。
	app.IssueLicense(map[string]int{
		"screen": -1, "template": -1, "composite": -1,
		"datasource": -1, "dataset": 5, "member": -1, "announcement": -1,
	}, nil)
	admin := app.Login("admin", "Admin@123")

	for _, name := range []string{"降级前的大屏 A", "降级前的大屏 B"} {
		resp := app.Do(http.MethodPost, "/api/screens",
			map[string]any{"name": name, "width": 1920, "height": 1080}, admin)
		if resp.Status != http.StatusCreated {
			t.Fatalf("建屏失败(期望 201): status=%d body=%s", resp.Status, resp.Body)
		}
	}
	if total, length := listCounts(t, app, "/api/screens?page=1&pageSize=10", admin); total != 3 || length != 3 {
		t.Fatalf("降级前应能看到全部 3 个大屏，得到 total=%d len=%d", total, length)
	}

	// 2. 换成小配额授权（screen=2，其余不限）：库内 3 个超出授权，只能看到 2 个。
	app.IssueLicense(map[string]int{
		"screen": 2, "template": -1, "composite": -1,
		"datasource": -1, "dataset": 5, "member": -1, "announcement": -1,
	}, nil)

	if total, length := listCounts(t, app, "/api/screens?page=1&pageSize=10", admin); total != 2 || length != 2 {
		t.Errorf("超出授权的大屏被展示了: total=%d len=%d, 期望 2/2", total, length)
	}

	if limit, present := quotaLimitOf(t, app, "/api/screens?page=1&pageSize=10", admin); !present || limit != 2 {
		t.Errorf("被裁剪的列表应带 quotaLimit=2: limit=%d present=%v", limit, present)
	}

	// 3. 页码落在授权窗口之外：返回空列表，但 total 仍应报授权上限（不是 0、也不是库内总数）。
	if total, length := listCounts(t, app, "/api/screens?page=2&pageSize=10", admin); total != 2 || length != 0 {
		t.Errorf("越界页应为空列表且 total=2: total=%d len=%d", total, length)
	}

	if limit, present := quotaLimitOf(t, app, "/api/screens?page=2&pageSize=10", admin); !present || limit != 2 {
		t.Errorf("越界页同样要带裁剪标记: limit=%d present=%v", limit, present)
	}

	// 4. 未被裁剪的资源不受影响：模板 -1（无限）、数据集上限 5 恰好等于库内条数。
	if total, length := listCounts(t, app, "/api/templates?page=1&pageSize=10", admin); total != 3 || length != 3 {
		t.Errorf("无限配额的模板列表被误裁剪: total=%d len=%d", total, length)
	}
	if total, length := listCounts(t, app, "/api/datasets?page=1&pageSize=10", admin); total != 5 || length != 5 {
		t.Errorf("未超上限的数据集列表被误裁剪: total=%d len=%d", total, length)
	}

	if _, present := quotaLimitOf(t, app, "/api/templates?page=1&pageSize=10", admin); present {
		t.Error("无限配额的列表不应带 quotaLimit 标记")
	}
	if _, present := quotaLimitOf(t, app, "/api/datasets?page=1&pageSize=10", admin); present {
		t.Error("未超上限的列表不应带 quotaLimit 标记（否则前端会提示一个虚假的上限）")
	}

	// 5. 创建门禁不回归：库内 3 个 ≥ 授权 2 个，再建必须 403 B0540。
	resp := app.Do(http.MethodPost, "/api/screens",
		map[string]any{"name": "降级后的大屏", "width": 1920, "height": 1080}, admin)
	if resp.Status != http.StatusForbidden {
		t.Errorf("超限创建未被拦截: status=%d body=%s", resp.Status, resp.Body)
	}
	resp.FailWith(t, "B0540")
}
