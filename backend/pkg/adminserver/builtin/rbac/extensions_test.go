package rbac_test

import (
	"context"
	"testing"

	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/builtin/auth"
	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/database"
	"kama/backend/pkg/adminserver/model/entity"
	bizsvc "kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
)

type fakeOrgUnits map[uint]struct{}

func (f fakeOrgUnits) UserOrgUnitExists(_ context.Context, deptID uint) (bool, error) {
	_, ok := f[deptID]
	return ok, nil
}

type scopeState struct {
	name    string
	enabled bool
}

type fakePermissionScope map[uint]scopeState

func (f fakePermissionScope) PermissionScopeExists(_ context.Context, serviceID uint) (bool, error) {
	_, ok := f[serviceID]
	return ok, nil
}

func (f fakePermissionScope) PermissionScopeName(_ context.Context, serviceID uint) (string, error) {
	return f[serviceID].name, nil
}

func (f fakePermissionScope) PermissionScopeEnabled(_ context.Context, serviceID uint) (bool, error) {
	return f[serviceID].enabled, nil
}

type recordingAudit struct {
	actions []string
}

func (r *recordingAudit) Append(_ context.Context, _, action, _, _ string) error {
	r.actions = append(r.actions, action)
	return nil
}

func openRBACTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := database.OpenMemorySQLite()
	if err != nil {
		t.Fatalf("OpenMemorySQLite failed: %v", err)
	}
	t.Cleanup(func() { _ = database.CloseDB(db) })
	if err := db.AutoMigrate(
		&entity.SysUser{},
		&entity.SysRole{},
		&entity.SysPermission{},
		&entity.SysUserRole{},
		&entity.SysRolePermission{},
	); err != nil {
		t.Fatalf("AutoMigrate failed: %v", err)
	}
	return db
}

func requireBizCode(t *testing.T, err error, code string) {
	t.Helper()
	biz := bizsvc.AsBizError(err)
	if biz == nil || biz.Code.Code != code {
		t.Fatalf("expected business code %s, got %v", code, err)
	}
}

func TestUserDeptIDCRUDAndValidation(t *testing.T) {
	ctx := context.Background()
	db := openRBACTestDB(t)
	roles := rbac.NewRoleRepo(db)
	users := rbac.NewUserRepo(db)
	perms := rbac.NewPermissionRepo(db)
	cache := rbac.NewPermCache(users, perms)
	audit := &recordingAudit{}

	role := &entity.SysRole{Code: "dept-role", Name: "部门角色", Status: entity.StatusEnabled}
	if err := roles.Create(ctx, role); err != nil {
		t.Fatalf("create role failed: %v", err)
	}
	validator := fakeOrgUnits{7: {}, 8: {}}
	svc := rbac.NewUserService(users, roles, cache, audit, validator)

	// 避开框架约定的 SuperAdminID=1，确保删除保护针对的是业务账号。
	placeholder := &entity.SysUser{BaseModel: entity.BaseModel{ID: 100}, Username: "seed-placeholder", Password: "hash", Status: entity.StatusEnabled}
	if err := db.Create(placeholder).Error; err != nil {
		t.Fatalf("advance user id sequence failed: %v", err)
	}
	if err := db.Unscoped().Delete(&entity.SysUser{}, 100).Error; err != nil {
		t.Fatalf("remove id placeholder failed: %v", err)
	}
	created, err := svc.Create(ctx, &rbac.CreateUserReq{
		Username: "dept-user",
		Password: "ValidPass1",
		DeptID:   7,
		RoleIDs:  []uint{role.ID},
	}, "tester")
	if err != nil {
		t.Fatalf("create user with dept failed: %v", err)
	}
	if created.DeptID != 7 {
		t.Fatalf("expected deptId=7, got %d", created.DeptID)
	}

	page, err := svc.List(ctx, pagex.Page{Page: 1, PageSize: 20}, "", "", nil, 0, 7)
	if err != nil {
		t.Fatalf("list users by dept failed: %v", err)
	}
	if page.Total != 1 || len(page.List) != 1 || page.List[0].DeptID != 7 {
		t.Fatalf("unexpected dept-filtered page: %+v", page)
	}
	got, err := svc.Get(ctx, created.ID)
	if err != nil || got.DeptID != 7 {
		t.Fatalf("get user dept failed: user=%+v err=%v", got, err)
	}

	_, err = svc.Update(ctx, created.ID, &rbac.UpdateUserReq{
		DeptID:  999,
		RoleIDs: []uint{role.ID},
	}, "tester")
	requireBizCode(t, err, errcode.A0100.Code)

	updated, err := svc.Update(ctx, created.ID, &rbac.UpdateUserReq{
		Nickname: "已调整部门",
		DeptID:   8,
		RoleIDs:  []uint{role.ID},
	}, "tester")
	if err != nil {
		t.Fatalf("update user dept failed: %v", err)
	}
	if updated.DeptID != 8 {
		t.Fatalf("expected updated deptId=8, got %d", updated.DeptID)
	}
	if err := svc.Delete(ctx, created.ID, 999, "tester"); err != nil {
		t.Fatalf("delete user failed: %v", err)
	}
	if _, err := svc.Get(ctx, created.ID); err == nil {
		t.Fatal("deleted user must not be returned")
	}

	generic := rbac.NewUserService(users, roles, cache, nil)
	_, err = generic.Create(ctx, &rbac.CreateUserReq{
		Username: "generic-user",
		Password: "ValidPass1",
		DeptID:   7,
		RoleIDs:  []uint{role.ID},
	}, "tester")
	requireBizCode(t, err, errcode.A0100.Code)
}

func TestPermissionCRUDAndServiceScopeFiltering(t *testing.T) {
	ctx := context.Background()
	db := openRBACTestDB(t)
	users := rbac.NewUserRepo(db)
	roles := rbac.NewRoleRepo(db)
	permRepo := rbac.NewPermissionRepo(db)
	scope := fakePermissionScope{
		10: {name: "客户服务", enabled: true},
		20: {name: "停用服务", enabled: false},
	}
	cache := rbac.NewPermCache(users, permRepo, scope)
	audit := &recordingAudit{}
	svc := rbac.NewPermissionService(permRepo, cache, scope, audit)

	parent, err := svc.Create(ctx, &rbac.SavePermissionReq{
		ServiceID: 10,
		Name:      "客户菜单", Code: "customer", Type: entity.PermTypeMenu, Route: "/customer",
	}, "tester")
	if err != nil {
		t.Fatalf("create parent permission failed: %v", err)
	}
	if parent.ServiceName != "客户服务" {
		t.Fatalf("expected serviceName, got %q", parent.ServiceName)
	}
	child, err := svc.Create(ctx, &rbac.SavePermissionReq{
		ParentID: parent.ID, ServiceID: 10,
		Name: "查看客户", Code: "customer:view", Type: entity.PermTypeAction,
	}, "tester")
	if err != nil {
		t.Fatalf("create child permission failed: %v", err)
	}
	_, err = svc.Create(ctx, &rbac.SavePermissionReq{
		ServiceID: 20, Name: "停用动作", Code: "disabled:view", Type: entity.PermTypeAction,
	}, "tester")
	if err != nil {
		t.Fatalf("disabled service permission should remain manageable: %v", err)
	}
	platform, err := svc.Create(ctx, &rbac.SavePermissionReq{
		Name: "平台动作", Code: "platform:view", Type: entity.PermTypeAction,
	}, "tester")
	if err != nil {
		t.Fatalf("create platform permission failed: %v", err)
	}

	_, err = svc.Create(ctx, &rbac.SavePermissionReq{
		ServiceID: 10, Name: "重复", Code: "customer", Type: entity.PermTypeAction,
	}, "tester")
	requireBizCode(t, err, errcode.A0440.Code)
	_, err = svc.Create(ctx, &rbac.SavePermissionReq{
		ServiceID: 10, Name: "缺路由", Code: "missing:route", Type: entity.PermTypeMenu,
	}, "tester")
	requireBizCode(t, err, errcode.A0100.Code)
	_, err = svc.Create(ctx, &rbac.SavePermissionReq{
		ParentID: 99999, Name: "孤儿", Code: "orphan", Type: entity.PermTypeAction,
	}, "tester")
	requireBizCode(t, err, errcode.A0100.Code)

	updated, err := svc.Update(ctx, parent.ID, &rbac.SavePermissionReq{
		ServiceID: 10, Name: "客户菜单（已更新）", Code: "customer", Type: entity.PermTypeMenu, Route: "/customer",
	}, "tester")
	if err != nil || updated.Name != "客户菜单（已更新）" {
		t.Fatalf("update permission failed: node=%+v err=%v", updated, err)
	}
	updated, err = svc.Update(ctx, parent.ID, &rbac.SavePermissionReq{
		ParentID: child.ID, ServiceID: 10, Name: "客户菜单（已更新）", Code: "customer", Type: entity.PermTypeMenu, Route: "/customer",
	}, "tester")
	requireBizCode(t, err, errcode.A0100.Code)
	if updated != nil {
		t.Fatal("cycle update must not return a node")
	}

	tree, err := svc.Tree(ctx, uintPointer(10))
	if err != nil {
		t.Fatalf("filter management tree by service failed: %v", err)
	}
	flat := flattenPermissionNodes(tree.Tree)
	if len(flat) != 2 || flat[0].ServiceName != "客户服务" {
		t.Fatalf("unexpected service-filtered management tree: %+v", flat)
	}
	allTree, err := svc.Tree(ctx, nil)
	if err != nil {
		t.Fatalf("load full management tree failed: %v", err)
	}
	allFlat := flattenPermissionNodes(allTree.Tree)
	if !containsPermissionCode(allFlat, "disabled:view") {
		t.Fatal("management tree must retain permissions from disabled services")
	}

	role := &entity.SysRole{Code: "scope-role", Name: "范围角色", Status: entity.StatusEnabled}
	if err := roles.Create(ctx, role); err != nil {
		t.Fatalf("create role failed: %v", err)
	}
	user := &entity.SysUser{Username: "scope-user", Password: "hash", Status: entity.StatusEnabled}
	if err := users.Create(ctx, user, []uint{role.ID}); err != nil {
		t.Fatalf("create user failed: %v", err)
	}
	allPermissions, err := permRepo.ListAll(ctx)
	if err != nil {
		t.Fatalf("list permissions failed: %v", err)
	}
	ids := make([]uint, 0, len(allPermissions))
	for _, permission := range allPermissions {
		ids = append(ids, permission.ID)
	}
	if err := permRepo.GrantPermissions(ctx, role.ID, ids); err != nil {
		t.Fatalf("grant permissions failed: %v", err)
	}
	cache.InvalidateAll()
	authz, err := cache.Authorization(ctx, user.ID)
	if err != nil {
		t.Fatalf("resolve ordinary authorization failed: %v", err)
	}
	if !containsString(authz.Codes(), "customer:view") || !containsString(authz.Codes(), "platform:view") || containsString(authz.Codes(), "disabled:view") {
		t.Fatalf("ordinary permission codes were not scope-filtered: %v", authz.Codes())
	}

	authSvc := auth.NewService(users, permRepo, cache, nil, nil, nil)
	menus, err := authSvc.Menus(ctx, user.ID)
	if err != nil {
		t.Fatalf("load ordinary menus failed: %v", err)
	}
	menuFlat := flattenPermissionNodes(menus)
	if !containsPermissionCode(menuFlat, "customer") || containsPermissionCode(menuFlat, "disabled:view") {
		t.Fatalf("ordinary menus were not scope-filtered: %+v", menuFlat)
	}

	if err := svc.Delete(ctx, parent.ID, "tester"); err == nil {
		t.Fatal("permission with children must not be deleted")
	} else {
		requireBizCode(t, err, errcode.A0430.Code)
	}
	if err := svc.Delete(ctx, child.ID, "tester"); err != nil {
		t.Fatalf("delete leaf permission failed: %v", err)
	}
	var links int64
	if err := db.Model(&entity.SysRolePermission{}).Where("permission_id = ?", child.ID).Count(&links).Error; err != nil {
		t.Fatalf("count role links failed: %v", err)
	}
	if links != 0 {
		t.Fatalf("expected role grants to be cascaded, got %d", links)
	}
	if err := svc.Delete(ctx, parent.ID, "tester"); err != nil {
		t.Fatalf("delete parent permission failed: %v", err)
	}
	if platform.ServiceID != 0 {
		t.Fatalf("serviceId=0 must remain platform generic, got %d", platform.ServiceID)
	}
	for _, action := range []string{
		bizsvc.ActPermissionCreate,
		bizsvc.ActPermissionUpdate,
		bizsvc.ActPermissionDelete,
	} {
		if !containsString(audit.actions, action) {
			t.Fatalf("missing permission audit action %s: %v", action, audit.actions)
		}
	}
}

func TestGenericHostRejectsUnregisteredScopes(t *testing.T) {
	ctx := context.Background()
	db := openRBACTestDB(t)
	users := rbac.NewUserRepo(db)
	roles := rbac.NewRoleRepo(db)
	permRepo := rbac.NewPermissionRepo(db)
	cache := rbac.NewPermCache(users, permRepo)

	legacyScoped := &entity.SysPermission{
		ServiceID: 77, Name: "旧归属节点", Code: "legacy:view", Type: entity.PermTypeAction, Status: entity.StatusEnabled,
	}
	platform := &entity.SysPermission{
		Name: "平台节点", Code: "platform:view", Type: entity.PermTypeAction, Status: entity.StatusEnabled,
	}
	if err := db.Create(legacyScoped).Error; err != nil {
		t.Fatalf("insert legacy scoped permission failed: %v", err)
	}
	if err := db.Create(platform).Error; err != nil {
		t.Fatalf("insert platform permission failed: %v", err)
	}
	svc := rbac.NewPermissionService(permRepo, cache, nil, nil)
	_, err := svc.Create(ctx, &rbac.SavePermissionReq{
		ServiceID: 77, Name: "新归属节点", Code: "new:view", Type: entity.PermTypeAction,
	}, "tester")
	requireBizCode(t, err, errcode.A0100.Code)

	role := &entity.SysRole{Code: "generic-role", Name: "通用角色", Status: entity.StatusEnabled}
	if err := roles.Create(ctx, role); err != nil {
		t.Fatalf("create role failed: %v", err)
	}
	user := &entity.SysUser{Username: "generic-scope-user", Password: "hash", Status: entity.StatusEnabled}
	if err := users.Create(ctx, user, []uint{role.ID}); err != nil {
		t.Fatalf("create user failed: %v", err)
	}
	if err := permRepo.GrantPermissions(ctx, role.ID, []uint{legacyScoped.ID, platform.ID}); err != nil {
		t.Fatalf("grant permissions failed: %v", err)
	}
	authz, err := cache.Authorization(ctx, user.ID)
	if err != nil {
		t.Fatalf("resolve generic authorization failed: %v", err)
	}
	if len(authz.Codes()) != 1 || authz.Codes()[0] != "platform:view" {
		t.Fatalf("generic host must hide unregistered scope permissions, got %v", authz.Codes())
	}
	filtered, err := cache.FilterPermissionsByScope(ctx, []entity.SysPermission{*legacyScoped, *platform})
	if err != nil {
		t.Fatalf("filter generic menu permissions failed: %v", err)
	}
	if len(filtered) != 1 || filtered[0].ServiceID != 0 {
		t.Fatalf("generic host must keep only serviceId=0 menus, got %+v", filtered)
	}
	tree, err := svc.Tree(ctx, nil)
	if err != nil {
		t.Fatalf("generic management tree failed: %v", err)
	}
	for _, node := range flattenPermissionNodes(tree.Tree) {
		if node.ServiceID != 0 && node.ServiceName != "" {
			t.Fatalf("unregistered scope must not invent a service name: %+v", node)
		}
	}
}

func uintPointer(value uint) *uint { return &value }

func flattenPermissionNodes(nodes []rbac.PermissionNode) []rbac.PermissionNode {
	out := make([]rbac.PermissionNode, 0, len(nodes))
	for _, node := range nodes {
		out = append(out, node)
		out = append(out, flattenPermissionNodes(node.Children)...)
	}
	return out
}

func containsPermissionCode(nodes []rbac.PermissionNode, code string) bool {
	for _, node := range nodes {
		if node.Code == code {
			return true
		}
	}
	return false
}

func containsString(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}
