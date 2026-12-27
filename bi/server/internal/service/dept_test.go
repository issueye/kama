package service_test

import (
	"context"
	"testing"

	"gorm.io/gorm"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"bi/internal/service"
	"bi/internal/testutil"
	adminentity "kama/backend/pkg/adminserver/model/entity"
)

func setupDept(t *testing.T) (context.Context, *service.DeptService, *repository.DeptRepo, *gorm.DB) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	repo := repository.NewDeptRepo(db)
	return context.Background(), service.NewDeptService(repo), repo, db
}

func deptPayload(parentID uint, name string) *service.DeptPayload {
	return &service.DeptPayload{ParentID: parentID, Name: name, Sort: 1, Status: ptrStatus(entity.StatusEnabled)}
}

func TestDeptCreateAndTree(t *testing.T) {
	ctx, svc, _, _ := setupDept(t)

	root, err := svc.Create(ctx, deptPayload(0, "总公司"))
	if err != nil {
		t.Fatalf("创建根部门失败: %v", err)
	}
	child, err := svc.Create(ctx, deptPayload(root.ID, "技术部"))
	if err != nil {
		t.Fatalf("创建子部门失败: %v", err)
	}
	if child.ParentID != root.ID {
		t.Fatalf("子部门 parentId = %d，期望 %d", child.ParentID, root.ID)
	}

	tree, err := svc.Tree(ctx)
	if err != nil {
		t.Fatalf("读取部门树失败: %v", err)
	}
	if len(tree) != 1 || len(tree[0].Children) != 1 {
		t.Fatalf("树结构不正确: %+v", tree)
	}
	if tree[0].Children[0].Name != "技术部" {
		t.Fatalf("子节点名 = %s，期望 技术部", tree[0].Children[0].Name)
	}
}

func TestDeptSiblingNameUnique(t *testing.T) {
	ctx, svc, _, _ := setupDept(t)

	root, err := svc.Create(ctx, deptPayload(0, "总公司"))
	if err != nil {
		t.Fatalf("创建根部门失败: %v", err)
	}
	if _, err := svc.Create(ctx, deptPayload(root.ID, "技术部")); err != nil {
		t.Fatalf("创建技术部失败: %v", err)
	}
	// 同级重名 → A0100
	err = errOf(svc.Create(ctx, deptPayload(root.ID, "技术部")))
	requireFieldErr(t, err, "name")
}

func TestDeptOptionsFullPathAndEnabledOnly(t *testing.T) {
	ctx, svc, _, _ := setupDept(t)

	root, err := svc.Create(ctx, deptPayload(0, "总公司"))
	if err != nil {
		t.Fatalf("创建根部门失败: %v", err)
	}
	if _, err := svc.Create(ctx, deptPayload(root.ID, "技术部")); err != nil {
		t.Fatalf("创建技术部失败: %v", err)
	}

	opts, err := svc.Options(ctx)
	if err != nil {
		t.Fatalf("Options 失败: %v", err)
	}
	if len(opts) != 2 {
		t.Fatalf("options = %d 项，期望 2", len(opts))
	}
	if opts[1].PathName != "总公司 / 技术部" {
		t.Fatalf("pathName = %q，期望 「总公司 / 技术部」", opts[1].PathName)
	}

	// 禁用节点不进 options，但管理树仍可见
	if _, err := svc.Update(ctx, root.ID, &service.DeptPayload{
		ParentID: 0, Name: "总公司", Status: ptrStatus(entity.StatusDisabled),
	}); err != nil {
		t.Fatalf("禁用根部门失败: %v", err)
	}
	opts, err = svc.Options(ctx)
	if err != nil {
		t.Fatalf("Options 失败: %v", err)
	}
	if len(opts) != 1 || opts[0].Name != "技术部" {
		t.Fatalf("options 应只剩技术部: %+v", opts)
	}
	tree, err := svc.Tree(ctx)
	if err != nil {
		t.Fatalf("Tree 失败: %v", err)
	}
	if len(tree) != 1 {
		t.Fatalf("管理树应仍含禁用根部门: %+v", tree)
	}
}

func TestDeptUpdateRejectsSelfAndDescendantAsParent(t *testing.T) {
	ctx, svc, _, _ := setupDept(t)

	root, err := svc.Create(ctx, deptPayload(0, "总公司"))
	if err != nil {
		t.Fatalf("创建根部门失败: %v", err)
	}
	child, err := svc.Create(ctx, deptPayload(root.ID, "技术部"))
	if err != nil {
		t.Fatalf("创建技术部失败: %v", err)
	}
	grandchild, err := svc.Create(ctx, deptPayload(child.ID, "前端组"))
	if err != nil {
		t.Fatalf("创建前端组失败: %v", err)
	}

	// 挂到自身 → B0531
	err = errOf(svc.Update(ctx, child.ID, deptPayload(child.ID, "技术部")))
	requireBiz(t, err, bizcode.B0531.Code)

	// 挂到后代 → B0531
	err = errOf(svc.Update(ctx, root.ID, deptPayload(grandchild.ID, "总公司")))
	requireBiz(t, err, bizcode.B0531.Code)

	// 合法移动不受限：前端组挪到根下
	moved, err := svc.Update(ctx, grandchild.ID, deptPayload(root.ID, "前端组"))
	if err != nil {
		t.Fatalf("合法移动失败: %v", err)
	}
	if moved.ParentID != root.ID || moved.Name != "前端组" {
		t.Fatalf("移动结果不正确: %+v", moved)
	}
}

func TestDeptDeleteGuards(t *testing.T) {
	ctx, svc, depts, db := setupDept(t)

	root, err := svc.Create(ctx, deptPayload(0, "总公司"))
	if err != nil {
		t.Fatalf("创建根部门失败: %v", err)
	}
	child, err := svc.Create(ctx, deptPayload(root.ID, "技术部"))
	if err != nil {
		t.Fatalf("创建技术部失败: %v", err)
	}

	// 有子部门 → B0529
	requireBiz(t, svc.Delete(ctx, root.ID), bizcode.B0529.Code)

	// 部门下有用户 → B0530（直接造一条 framework 的 sys_user，绕开用户域的服务依赖）
	user := &adminentity.SysUser{Username: "zhang3", DeptID: child.ID, Status: adminentity.StatusEnabled}
	if err := db.Create(user).Error; err != nil {
		t.Fatalf("造用户失败: %v", err)
	}
	requireBiz(t, svc.Delete(ctx, child.ID), bizcode.B0530.Code)

	// 移走用户后可删
	if err := depts.Delete(ctx, child.ID); err != nil {
		t.Fatalf("删除空部门失败: %v", err)
	}
	requireBiz(t, svc.Delete(ctx, child.ID), bizcode.B0528.Code)
}

func TestDeptCreateWithMissingParent(t *testing.T) {
	ctx, svc, _, _ := setupDept(t)

	requireBiz(t, errOf(svc.Create(ctx, deptPayload(999, "孤儿部门"))), bizcode.B0528.Code)
}
