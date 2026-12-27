package migrator_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"gorm.io/gorm"

	"bi/internal/migrator"
	"bi/internal/model/entity"
	"bi/internal/testutil"
	adminrbac "kama/backend/pkg/adminserver/builtin/rbac"
	adminentity "kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/hashx"
)

// DOC-04 §5.2/§5.3 承认的组件类型。后端不校验类型枚举，所以种子写错类型不会报错，
// 只会在前端注册表里查不到实现、渲染成未知组件——只能靠这条断言兜住。
var contractWidgetTypes = []string{
	"text", "time", "stat", "line", "bar", "pie", "scatter", "radar",
	"gauge", "table", "ranking", "funnel", "border", "decoration", "image",
}

// seedAll 按生产顺序跑种子（迁移后种子由模块显式调用，migrator.RegisterSeed 注册表已删除）。
//
// 顺序即契约，见 internal/modules/modules.go：
// 框架内置 rbac（admin/operator/viewer 三角色 + system 目录）→ platform（BI 权限节点与演示账号）
// → basic（部门/字典）→ data（数据源/数据集）→ screen（演示大屏）→ template（内置模板）。
// SeedBusinessRbac 会按 code 找内置角色、按 code 找 system 目录挂子节点，框架种子没跑就会直接报错。
func seedAll(db *gorm.DB) error {
	if err := adminrbac.NewModule().Seeds(db); err != nil {
		return err
	}
	if err := migrator.SeedBusinessRbac(db, true); err != nil {
		return err
	}
	if err := migrator.SeedBasic(db); err != nil {
		return err
	}
	if err := migrator.SeedData(db); err != nil {
		return err
	}
	if err := migrator.SeedScreen(db); err != nil {
		return err
	}
	return migrator.SeedTemplate(db)
}

// runMigrate 在临时目录里跑完整迁移+种子。
// 换目录是必需的：演示业务库按相对路径 data/demo.db 落地，不隔离就会写进包目录。
func runMigrate(t *testing.T) *gorm.DB {
	t.Helper()
	t.Chdir(t.TempDir())
	db := testutil.OpenSQLite(t)
	if err := seedAll(db); err != nil {
		t.Fatalf("执行种子失败: %v", err)
	}
	return db
}

// DOC-04 §7 的联调账号：口令是契约的一部分（前端联调文档按它登录），种子哈希必须能验上。
func TestSeedDemoAccountsAndRoles(t *testing.T) {
	db := runMigrate(t)

	accounts := []struct {
		username string
		password string
		roleCode string
	}{
		{"admin", "Admin@123", adminentity.RoleAdmin},
		{"dev", "Dev@123", adminentity.RoleOperator},
		{"viewer", "Viewer@123", adminentity.RoleViewer},
	}
	for _, want := range accounts {
		var user adminentity.SysUser
		if err := db.Unscoped().Where("username = ?", want.username).First(&user).Error; err != nil {
			t.Fatalf("账号 %s 缺失: %v", want.username, err)
		}
		if user.Status != adminentity.StatusEnabled {
			t.Errorf("账号 %s 应为启用态，实际 status=%d", want.username, user.Status)
		}
		if err := hashx.Match(user.Password, want.password); err != nil {
			t.Errorf("账号 %s 的口令摘要与文档口令不一致: %v", want.username, err)
		}

		// 绑定到框架内置角色：超管少了 admin 角色，网络层的超管短路失效、后台直接进不去。
		binding := userRoleCodes(t, db, user.ID)
		if len(binding) != 1 || binding[0] != want.roleCode {
			t.Errorf("账号 %s 的角色 = %v，期望仅 %s", want.username, binding, want.roleCode)
		}
	}

	for _, code := range []string{adminentity.RoleAdmin, adminentity.RoleOperator, adminentity.RoleViewer} {
		var role adminentity.SysRole
		if err := db.Where("code = ?", code).First(&role).Error; err != nil {
			t.Fatalf("内置角色 %s 缺失（框架 rbac 种子未执行？）: %v", code, err)
		}
		if !role.Builtin {
			t.Errorf("内置角色 %s 应带 builtin 标记", code)
		}
	}
}

// BI 自有权限节点（DOC-04 §1.4 的 BI 段）必须按父子关系落库；
// 关键的菜单节点缺一个，前端就少一个入口，所以逐个断言 code / type / parent。
func TestSeedBusinessPermissionNodes(t *testing.T) {
	db := runMigrate(t)

	nodes := []struct {
		code, typ, parent string
	}{
		{"bi", adminentity.PermTypeCatalog, ""},
		{"bi:datasource", adminentity.PermTypeMenu, "bi"},
		{"bi:datasource:create", adminentity.PermTypeAction, "bi:datasource"},
		{"bi:dataset:query", adminentity.PermTypeAction, "bi:dataset"},
		{"bi:screen", adminentity.PermTypeMenu, "bi"},
		{"bi:screen:publish", adminentity.PermTypeAction, "bi:screen"},
		{"bi:template:use", adminentity.PermTypeAction, "bi:template"},
		{"bi:composite:use", adminentity.PermTypeAction, "bi:composite"},
		{"bi:asset:create", adminentity.PermTypeAction, "bi:asset"},
		{"bi:announce:update", adminentity.PermTypeAction, "bi:announce"},
		{"system:dept", adminentity.PermTypeMenu, "system"},
		{"system:dept:delete", adminentity.PermTypeAction, "system:dept"},
		{"system:dict", adminentity.PermTypeMenu, "system"},
		{"system:dict:delete", adminentity.PermTypeAction, "system:dict"},
		{"system:platform", adminentity.PermTypeMenu, "system"},
		{"system:platform:list", adminentity.PermTypeAction, "system:platform"},
	}
	for _, want := range nodes {
		var row adminentity.SysPermission
		if err := db.Where("code = ?", want.code).First(&row).Error; err != nil {
			t.Errorf("权限节点 %s 缺失: %v", want.code, err)
			continue
		}
		if row.Type != want.typ {
			t.Errorf("权限节点 %s type = %q，期望 %q", want.code, row.Type, want.typ)
		}
		if want.parent == "" {
			if row.ParentID != 0 {
				t.Errorf("权限节点 %s 应为根节点，实际 parent_id=%d", want.code, row.ParentID)
			}
			continue
		}
		var parent adminentity.SysPermission
		if err := db.Where("code = ?", want.parent).First(&parent).Error; err != nil {
			t.Errorf("权限节点 %s 的父节点 %s 缺失（框架 seed 或本域漏写）: %v", want.code, want.parent, err)
			continue
		}
		if row.ParentID != parent.ID {
			t.Errorf("权限节点 %s parent_id = %d，期望父节点 %s(%d)", want.code, row.ParentID, want.parent, parent.ID)
		}
	}

	var totalDB, biCount int64
	if err := db.Model(&adminentity.SysPermission{}).Count(&totalDB).Error; err != nil {
		t.Fatalf("统计权限失败: %v", err)
	}
	// §1.4 的权限树：框架域（工作台 + system 下的用户/角色/权限/审计/设置）25 个，
	// BI 域（bi:* 与 system 下的部门/字典/平台设置）61 个；少一批就说明某个域的种子漏了。
	if totalDB < 80 {
		t.Errorf("权限编码 = %d，期望 ≥ 80", totalDB)
	}
	if err := db.Model(&adminentity.SysPermission{}).
		Where("code = ? OR code LIKE ?", "bi", "bi:%").
		Or("code LIKE ? OR code LIKE ?", "system:dept%", "system:dict%").
		Or("code = ? OR code LIKE ?", "system:platform", "system:platform:%").
		Count(&biCount).Error; err != nil {
		t.Fatalf("统计 BI 权限失败: %v", err)
	}
	if biCount < 60 {
		t.Errorf("BI 域权限编码 = %d，期望 ≥ 60（DOC-04 §1.4）", biCount)
	}
}

// 框架内置角色的 BI 授权补齐：admin 拿全站，viewer 只读。
// 授权漏了会表现为"菜单看不见/按钮 403"，因此这里按编码逐项核对。
func TestSeedRoleGrants(t *testing.T) {
	db := runMigrate(t)

	var totalPerms int64
	if err := db.Model(&adminentity.SysPermission{}).Count(&totalPerms).Error; err != nil {
		t.Fatalf("统计权限失败: %v", err)
	}
	// 超管必须拿到每一个节点：框架 seed 负责框架域，BI seed 负责 BI 域，两者合起来才满。
	adminCodes := roleGrantedCodes(t, db, adminentity.RoleAdmin)
	if int64(len(adminCodes)) != totalPerms {
		t.Errorf("admin 授权数 = %d，期望等于全部权限节点数 %d（缺：%v）",
			len(adminCodes), totalPerms, missing(t, db, adminCodes))
	}

	viewer := roleGrantedCodes(t, db, adminentity.RoleViewer)
	for _, code := range []string{"bi", "bi:screen", "bi:screen:list", "bi:screen:view",
		"bi:template:list", "bi:composite:list", "bi:asset:list"} {
		if !slices.Contains(viewer, code) {
			t.Errorf("viewer 缺少只读节点 %s", code)
		}
	}
	for _, code := range []string{"bi:screen:create", "bi:screen:update", "bi:screen:delete",
		"bi:screen:publish", "bi:datasource:create", "bi:template:delete", "system:user:delete"} {
		if slices.Contains(viewer, code) {
			t.Errorf("viewer 不该拿到写节点 %s", code)
		}
	}

	// 运营角色拿到 BI 域的写入能力（BI seed 把它当 admin 之外的"数据开发"角色用）。
	operator := roleGrantedCodes(t, db, adminentity.RoleOperator)
	for _, code := range []string{"bi:screen", "bi:screen:create", "bi:dataset:query", "system:dept:list"} {
		if !slices.Contains(operator, code) {
			t.Errorf("operator 缺少节点 %s", code)
		}
	}
	if slices.Contains(operator, "system:user:create") {
		t.Error("operator 不该拿到用户管理写权限（框架种子只给只读）")
	}
}

// §7 的内置字典：3 类 8 项必须齐备且为启用态。
func TestSeedBuiltinDicts(t *testing.T) {
	db := runMigrate(t)

	want := map[string][][2]string{
		"sys_gender":      {{"男", "male"}, {"女", "female"}, {"未知", "unknown"}},
		"sys_yes_no":      {{"是", "yes"}, {"否", "no"}},
		"bi_screen_theme": {{"深色", "dark"}, {"浅色", "light"}},
	}
	for code, items := range want {
		var typ entity.SysDictType
		if err := db.Where("code = ?", code).First(&typ).Error; err != nil {
			t.Fatalf("字典类型 %s 缺失: %v", code, err)
		}
		if typ.Status != entity.StatusEnabled {
			t.Errorf("字典类型 %s 应为启用态", code)
		}
		for _, item := range items {
			var n int64
			if err := db.Model(&entity.SysDictData{}).
				Where("dict_type = ? AND label = ? AND value = ? AND status = 1", code, item[0], item[1]).
				Count(&n).Error; err != nil {
				t.Fatalf("统计字典数据 %s/%s 失败: %v", code, item[1], err)
			}
			if n != 1 {
				t.Errorf("字典数据 %s/%s（%s）= %d 条，期望 1", code, item[1], item[0], n)
			}
		}
	}
}

// §7 的部门树与种子账号绑定：总公司 → 技术部/运营部，admin/dev/viewer 各归其位。
func TestSeedDeptTreeAndUserBinding(t *testing.T) {
	db := runMigrate(t)

	var root entity.SysDept
	if err := db.Where("name = ? AND parent_id = 0", "总公司").First(&root).Error; err != nil {
		t.Fatalf("根部门缺失: %v", err)
	}
	children := map[string]bool{"技术部": false, "运营部": false}
	var rows []entity.SysDept
	if err := db.Where("parent_id = ?", root.ID).Find(&rows).Error; err != nil {
		t.Fatalf("读取子部门失败: %v", err)
	}
	for _, row := range rows {
		if _, ok := children[row.Name]; ok {
			children[row.Name] = true
		}
	}
	for name, found := range children {
		if !found {
			t.Errorf("根部门下缺少子部门 %s", name)
		}
	}

	binding := map[string]string{"admin": "总公司", "dev": "技术部", "viewer": "运营部"}
	for username, deptName := range binding {
		var user adminentity.SysUser
		if err := db.Where("username = ?", username).First(&user).Error; err != nil {
			t.Fatalf("账号 %s 缺失: %v", username, err)
		}
		var dept entity.SysDept
		if err := db.Where("id = ?", user.DeptID).First(&dept).Error; err != nil {
			t.Fatalf("账号 %s 的部门不存在 (dept_id=%d): %v", username, user.DeptID, err)
		}
		if dept.Name != deptName {
			t.Errorf("账号 %s 归属 = %s，期望 %s", username, dept.Name, deptName)
		}
	}
}

func TestSeedDemoDataSourceAndDatasets(t *testing.T) {
	db := runMigrate(t)

	var ds entity.BiDataSource
	if err := db.Where("name = ?", "本地演示库").First(&ds).Error; err != nil {
		t.Fatalf("演示数据源缺失: %v", err)
	}
	if ds.Type != "sqlite" || ds.FilePath != "data/demo.db" {
		t.Errorf("演示数据源 = %s/%s，期望 sqlite/data/demo.db", ds.Type, ds.FilePath)
	}
	// 种子约定"文件不存在则自动创建示例表与数据"（§7）。
	if _, err := os.Stat(filepath.FromSlash(ds.FilePath)); err != nil {
		t.Errorf("演示业务库文件未生成 %s: %v", ds.FilePath, err)
	}
	// sqlite 数据源没有口令，密文列必须留空——非空说明加密链路被误用。
	if ds.PasswordCipher != "" {
		t.Errorf("sqlite 数据源不该有口令密文，得到 %q", clip(ds.PasswordCipher, 24))
	}

	var names []string
	if err := db.Model(&entity.BiDataSet{}).Where("datasource_id = ?", ds.ID).Pluck("name", &names).Error; err != nil {
		t.Fatalf("查数据集失败: %v", err)
	}
	slices.Sort(names)
	want := []string{"全国城市网点分布", "区域销售排名", "品类占比", "月度销售额"}
	slices.Sort(want)
	if !slices.Equal(names, want) {
		t.Errorf("示例数据集 = %v，期望 %v", names, want)
	}

	// 内置脚本引擎数据源与脚本数据集是"零外部依赖也能取数"的兜底，缺了脚本组件就没数据可渲染。
	var scriptDS entity.BiDataSource
	if err := db.Where("name = ?", "内置脚本引擎").First(&scriptDS).Error; err != nil {
		t.Fatalf("内置脚本数据源缺失: %v", err)
	}
	if scriptDS.Type != entity.DSScript {
		t.Errorf("内置脚本数据源 type = %q，期望 %q", scriptDS.Type, entity.DSScript)
	}
	var scriptCnt int64
	if err := db.Model(&entity.BiDataSet{}).
		Where("datasource_id = ? AND name = ?", scriptDS.ID, "实时动态Mock指标(脚本)").
		Count(&scriptCnt).Error; err != nil {
		t.Fatalf("统计脚本数据集失败: %v", err)
	}
	if scriptCnt != 1 {
		t.Errorf("脚本示例数据集 = %d 条，期望 1", scriptCnt)
	}
}

func TestSeedDemoScreenIsPublishedWithEightContractWidgets(t *testing.T) {
	db := runMigrate(t)

	var screen entity.BiScreen
	if err := db.Where("code = ?", "demo-overview").First(&screen).Error; err != nil {
		t.Fatalf("演示大屏缺失: %v", err)
	}
	if screen.Status != entity.ScreenPublished {
		t.Errorf("演示大屏 status = %q，§7 要求 published（前端要能直链投放视图）", screen.Status)
	}
	if screen.PublishAt == nil {
		t.Error("已发布的演示屏 publishAt 为空")
	}
	if screen.PublishToken == "" {
		t.Error("已发布的演示屏缺投放令牌，前端拼不出免登录投放链接")
	}

	// 归属人按用户名解析（框架接管账号表后自增 ID 不再固定）：必须是联调超管 admin。
	var admin adminentity.SysUser
	if err := db.Where("username = ?", "admin").First(&admin).Error; err != nil {
		t.Fatalf("超管账号缺失: %v", err)
	}
	if screen.OwnerID != admin.ID {
		t.Errorf("ownerId = %d，期望联调超管 admin(%d)", screen.OwnerID, admin.ID)
	}

	var widgets []entity.BiScreenWidget
	if err := db.Where("screen_id = ?", screen.ID).Order("z asc").Find(&widgets).Error; err != nil {
		t.Fatalf("查组件失败: %v", err)
	}
	if len(widgets) != 8 {
		t.Fatalf("组件数 = %d，§7 要求 8", len(widgets))
	}
	for i, w := range widgets {
		if w.Z != i+1 {
			t.Errorf("第 %d 个组件 z = %d，期望连续从 1 开始", i+1, w.Z)
		}
		if !slices.Contains(contractWidgetTypes, w.Type) {
			t.Errorf("组件 %q type = %q 不在 DOC-04 §5.2 类型集合内", w.Name, w.Type)
		}
		// 演示载荷一律 static：不依赖外部数据源也能开箱渲染。
		cfg := string(w.DataConfigJSON)
		if !strings.Contains(cfg, `"kind":"static"`) {
			t.Errorf("组件 %q dataConfig 非 static 形态: %s", w.Name, clip(cfg, 60))
		}
	}
}

// 内置模板是"新建大屏"的起点：3 套必须齐备、组件快照非空且为合法 JSON 数组。
func TestSeedBuiltinTemplates(t *testing.T) {
	db := runMigrate(t)

	want := map[string]string{"深色销售驾驶舱": "销售", "深色运营监控": "运维", "浅色简约看板": "通用"}
	for name, category := range want {
		var tpl entity.BiScreenTemplate
		if err := db.Where("name = ?", name).First(&tpl).Error; err != nil {
			t.Errorf("内置模板 %s 缺失: %v", name, err)
			continue
		}
		if tpl.Category != category {
			t.Errorf("模板 %s category = %q，期望 %q", name, tpl.Category, category)
		}
		if tpl.Width != 1920 || tpl.Height != 1080 {
			t.Errorf("模板 %s 画布 = %dx%d，期望 1920x1080", name, tpl.Width, tpl.Height)
		}
		raw := tpl.WidgetsJSON.String()
		if !strings.HasPrefix(strings.TrimSpace(raw), "[") || strings.TrimSpace(raw) == "[]" {
			t.Errorf("模板 %s 的组件快照应为非空 JSON 数组，实际=%s", name, clip(raw, 60))
		}
	}
}

// 幂等是 §7 的硬要求：重复启动不能把演示数据插成两份。
func TestSeedIsIdempotentAcrossRuns(t *testing.T) {
	db := runMigrate(t)
	before := seedCounts(t, db)

	if err := seedAll(db); err != nil {
		t.Fatalf("第二轮种子（含框架 rbac 与 BI 各域）: %v", err)
	}
	after := seedCounts(t, db)

	if before != after {
		t.Errorf("重复启动后种子数量变化:\n  第一次 %+v\n  第二次 %+v", before, after)
	}
}

type seedRowCounts struct {
	users, roles, perms, rolePerms, depts, dicts                      int64
	datasources, datasets, screens, widgets, templates, announcements int64
}

func seedCounts(t *testing.T, db *gorm.DB) seedRowCounts {
	t.Helper()
	count := func(model any) int64 {
		var n int64
		if err := db.Model(model).Count(&n).Error; err != nil {
			t.Fatalf("计数失败: %v", err)
		}
		return n
	}
	return seedRowCounts{
		users:         count(&adminentity.SysUser{}),
		roles:         count(&adminentity.SysRole{}),
		perms:         count(&adminentity.SysPermission{}),
		rolePerms:     count(&adminentity.SysRolePermission{}),
		depts:         count(&entity.SysDept{}),
		dicts:         count(&entity.SysDictData{}),
		datasources:   count(&entity.BiDataSource{}),
		datasets:      count(&entity.BiDataSet{}),
		screens:       count(&entity.BiScreen{}),
		widgets:       count(&entity.BiScreenWidget{}),
		templates:     count(&entity.BiScreenTemplate{}),
		announcements: count(&entity.BiAnnouncement{}),
	}
}

// userRoleCodes 返回账号绑定的角色 code 列表（升序，便于比对）。
func userRoleCodes(t *testing.T, db *gorm.DB, userID uint) []string {
	t.Helper()

	var links []adminentity.SysUserRole
	if err := db.Where("user_id = ?", userID).Find(&links).Error; err != nil {
		t.Fatalf("读取账号 %d 的角色失败: %v", userID, err)
	}
	out := make([]string, 0, len(links))
	for _, link := range links {
		var role adminentity.SysRole
		if err := db.Where("id = ?", link.RoleID).First(&role).Error; err != nil {
			t.Fatalf("读取角色 %d 失败: %v", link.RoleID, err)
		}
		out = append(out, role.Code)
	}
	slices.Sort(out)
	return out
}

// roleGrantedCodes 返回角色已授权的权限 code 列表（升序）。
func roleGrantedCodes(t *testing.T, db *gorm.DB, roleCode string) []string {
	t.Helper()

	var role adminentity.SysRole
	if err := db.Where("code = ?", roleCode).First(&role).Error; err != nil {
		t.Fatalf("角色 %s 缺失: %v", roleCode, err)
	}
	var ids []uint
	if err := db.Model(&adminentity.SysRolePermission{}).
		Where("role_id = ?", role.ID).Pluck("permission_id", &ids).Error; err != nil {
		t.Fatalf("读取角色 %s 授权失败: %v", roleCode, err)
	}
	out := make([]string, 0, len(ids))
	if len(ids) == 0 {
		return out
	}
	var rows []adminentity.SysPermission
	if err := db.Where("id IN ?", ids).Find(&rows).Error; err != nil {
		t.Fatalf("读取权限清单失败: %v", err)
	}
	for _, row := range rows {
		out = append(out, row.Code)
	}
	slices.Sort(out)
	return out
}

// missing 列出全量权限编码里 granted 未覆盖的部分，失败日志据此直接定位漏授的节点。
func missing(t *testing.T, db *gorm.DB, granted []string) []string {
	t.Helper()

	var rows []adminentity.SysPermission
	if err := db.Find(&rows).Error; err != nil {
		t.Fatalf("读取权限清单失败: %v", err)
	}
	var out []string
	for _, row := range rows {
		if !slices.Contains(granted, row.Code) {
			out = append(out, row.Code)
		}
	}
	slices.Sort(out)
	return out
}

// clip 截断长文本，避免失败日志被整段 JSON 或密文刷屏。
func clip(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

// seedDemoUsers 关闭时不播种演示账号，但权限目录与角色授权照常；
// 界面回收的权限/角色重启后不复活。
func TestSeedDemoUsersOffAndRevocationSticks(t *testing.T) {
	t.Chdir(t.TempDir())
	db := testutil.OpenSQLite(t)
	if err := adminrbac.NewModule().Seeds(db); err != nil {
		t.Fatalf("框架种子失败: %v", err)
	}
	if err := migrator.SeedBusinessRbac(db, false); err != nil {
		t.Fatalf("BI 种子失败: %v", err)
	}
	var users int64
	db.Model(&adminentity.SysUser{}).Count(&users)
	if users != 0 {
		t.Fatalf("seedDemoUsers=false 不应播种账号, 实际 %d 个", users)
	}
	var perms int64
	db.Model(&adminentity.SysPermission{}).Where("code = ?", "system:platform:update").Count(&perms)
	if perms != 1 {
		t.Fatalf("权限目录应照常播种, system:platform:update 行数 = %d", perms)
	}

	// 开启播种后回收 viewer 的一项权限与 dev 的角色，重启种子不应复活。
	if err := migrator.SeedBusinessRbac(db, true); err != nil {
		t.Fatalf("开启演示账号种子失败: %v", err)
	}
	var viewerRole adminentity.SysRole
	db.Where("code = ?", adminentity.RoleViewer).First(&viewerRole)
	var perm adminentity.SysPermission
	db.Where("code = ?", "bi:screen:list").First(&perm)
	db.Where("role_id = ? AND permission_id = ?", viewerRole.ID, perm.ID).
		Delete(&adminentity.SysRolePermission{})
	var dev adminentity.SysUser
	db.Where("username = ?", "dev").First(&dev)
	db.Where("user_id = ?", dev.ID).Delete(&adminentity.SysUserRole{})

	if err := migrator.SeedBusinessRbac(db, true); err != nil {
		t.Fatalf("重启种子失败: %v", err)
	}
	var links int64
	db.Model(&adminentity.SysRolePermission{}).
		Where("role_id = ? AND permission_id = ?", viewerRole.ID, perm.ID).Count(&links)
	if links != 0 {
		t.Fatalf("回收的权限被种子复活")
	}
	db.Model(&adminentity.SysUserRole{}).Where("user_id = ?", dev.ID).Count(&links)
	if links != 0 {
		t.Fatalf("摘掉的角色被种子复活")
	}
}
