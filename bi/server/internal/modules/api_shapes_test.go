// 本文件锁定「前端页面依赖的响应形状」：路径与权限码由 contract_test.go 保证，
// 而字段名与结构（deptId / roles 对象数组 / permissionIds 对象 / dashboard 键）只能靠这里。
//
// 为什么值得单独断言：这类漂移不报编译错、也不报运行错——
// 例如 `GET /roles/{id}/permissions` 曾返回裸数组而前端按 `permissionIds` 取值，
// 结果是授权树回填恒为空，而"全量授权（未列出即撤销）"下再保存就等于清空该角色权限。
package modules_test

import (
	"net/http"
	"testing"

	"bi/internal/apptest"
)

// unlimitedQuotas 让授权门禁放行且不做任何裁剪（-1 = 不限）。
func unlimitedQuotas() map[string]int {
	return map[string]int{
		"screen": -1, "template": -1, "composite": -1, "datasource": -1,
		"dataset": -1, "member": -1, "announcement": -1,
	}
}

func TestRolePermissionsResponseShape(t *testing.T) {
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)
	token := app.AdminToken()

	var roles struct {
		List []struct {
			ID   uint   `json:"id"`
			Code string `json:"code"`
		} `json:"list"`
	}
	app.Do(http.MethodGet, "/api/roles?page=1&pageSize=10", nil, token).OK(t).Decode(t, &roles)
	if len(roles.List) == 0 {
		t.Fatalf("角色列表为空，无法继续断言")
	}
	roleID := roles.List[0].ID

	// 出参必须是对象 `{permissionIds:[...]}`：前端授权树按该字段回填勾选。
	var resp struct {
		PermissionIDs *[]uint `json:"permissionIds"`
	}
	app.Do(http.MethodGet, "/api/roles/"+itoa(roleID)+"/permissions", nil, token).OK(t).Decode(t, &resp)
	if resp.PermissionIDs == nil {
		t.Fatalf("GET /api/roles/%d/permissions 的 data 缺少 permissionIds（前端回填授权树依赖它）", roleID)
	}
	if len(*resp.PermissionIDs) == 0 {
		t.Errorf("内置超级管理员角色应持有权限节点，实际为空")
	}
}

func TestUserViewCarriesDeptAndRoleObjects(t *testing.T) {
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)
	token := app.AdminToken()

	var page struct {
		List []struct {
			Username string `json:"username"`
			DeptID   uint   `json:"deptId"`
			Roles    []struct {
				ID   uint   `json:"id"`
				Code string `json:"code"`
				Name string `json:"name"`
			} `json:"roles"`
		} `json:"list"`
	}
	app.Do(http.MethodGet, "/api/users?page=1&pageSize=10", nil, token).OK(t).Decode(t, &page)
	if len(page.List) == 0 {
		t.Fatalf("用户列表为空，无法继续断言")
	}

	var admin *struct {
		Username string `json:"username"`
		DeptID   uint   `json:"deptId"`
		Roles    []struct {
			ID   uint   `json:"id"`
			Code string `json:"code"`
			Name string `json:"name"`
		} `json:"roles"`
	}
	for i := range page.List {
		if page.List[i].Username == "admin" {
			admin = &page.List[i]
			break
		}
	}
	if admin == nil {
		t.Fatalf("演示账号 admin 不在列表里")
	}
	// 部门归属由 BI 的 OrgUnitGate 校验，种子把 admin 绑到默认部门。
	if admin.DeptID == 0 {
		t.Errorf("admin 的 deptId 应为种子写入的部门 id，实际 0（部门列会显示 —）")
	}
	// roles 必须是对象数组：前端把它直接渲染成标签，字符串数组会抛 React 渲染错误。
	if len(admin.Roles) == 0 || admin.Roles[0].Code == "" || admin.Roles[0].Name == "" {
		t.Errorf("admin 的 roles 应为 [{id,code,name}] 对象数组，实际 %+v", admin.Roles)
	}
}

func TestDashboardAggregatesFrameworkAndBusinessStats(t *testing.T) {
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)
	token := app.AdminToken()

	var payload struct {
		Stats            map[string]int64 `json:"stats"`
		RecentScreens    []map[string]any `json:"recentScreens"`
		DatasourceHealth []map[string]any `json:"datasourceHealth"`
	}
	app.Do(http.MethodGet, "/api/dashboard", nil, token).OK(t).Decode(t, &payload)

	// 框架统计 + BI 业务贡献都要在（贡献缺席时页面显示 —，但演示种子下必须有数）。
	for _, key := range []string{"users", "roles", "screens", "publishedScreens", "datasources", "datasets", "templates"} {
		if _, ok := payload.Stats[key]; !ok {
			t.Errorf("工作台 stats 缺少 %q（框架或 BI 模块的贡献失效）", key)
		}
	}
	if payload.Stats["screens"] == 0 {
		t.Errorf("演示种子应写入 1 张大屏，实际 stats.screens=%d", payload.Stats["screens"])
	}
	// 业务贡献的列表字段合并进 data 顶层（框架 Apply 的语义），前端页面按同名字段消费。
	if len(payload.RecentScreens) == 0 {
		t.Errorf("工作台缺少 recentScreens（大屏模块的贡献失效）")
	}
	if len(payload.DatasourceHealth) == 0 {
		t.Errorf("工作台缺少 datasourceHealth（数据域模块的贡献失效）")
	}
}

func TestPlatformSettingsMergesDefaults(t *testing.T) {
	app := apptest.NewApp(t, true)
	app.IssueLicense(unlimitedQuotas(), nil)
	token := app.AdminToken()

	var resp struct {
		Settings map[string]string `json:"settings"`
	}
	app.Do(http.MethodGet, "/api/settings/platform", nil, token).OK(t).Decode(t, &resp)

	// 未落库的键取服务端内置默认值（平台设置页首次打开即有值）。
	for _, key := range []string{"map.tianditu.defaultLayer", "screen.defaultWidth", "general.title"} {
		if resp.Settings[key] == "" {
			t.Errorf("平台设置缺少内置默认值 %q", key)
		}
	}

	// 写入走框架的 PUT /settings（settings 子对象会被展平），随后应能读回。
	app.Do(http.MethodPut, "/api/settings", map[string]any{
		"settings": map[string]string{"screen.defaultWidth": "2560"},
	}, token).OK(t)

	var after struct {
		Settings map[string]string `json:"settings"`
	}
	app.Do(http.MethodGet, "/api/settings/platform", nil, token).OK(t).Decode(t, &after)
	if after.Settings["screen.defaultWidth"] != "2560" {
		t.Errorf("平台设置写入未生效：screen.defaultWidth=%q，期望 2560", after.Settings["screen.defaultWidth"])
	}
}

// itoa 避免为三处路径拼接引入 strconv 的重复导入（本文件只做字符串化）。
func itoa(v uint) string {
	if v == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for v > 0 {
		i--
		buf[i] = byte('0' + v%10)
		v /= 10
	}
	return string(buf[i:])
}
