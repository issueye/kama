package rbac_test

import (
	"context"
	"testing"
	"time"

	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/database"
	"kama/backend/pkg/adminserver/model/entity"
)

func TestPermCacheAndInvalidation(t *testing.T) {
	db, err := database.OpenMemorySQLite()
	if err != nil {
		t.Fatalf("OpenMemorySQLite failed: %v", err)
	}
	defer database.CloseDB(db)

	if err := db.AutoMigrate(
		&entity.SysUser{},
		&entity.SysRole{},
		&entity.SysPermission{},
		&entity.SysUserRole{},
		&entity.SysRolePermission{},
	); err != nil {
		t.Fatalf("AutoMigrate failed: %v", err)
	}

	userRepo := rbac.NewUserRepo(db)
	roleRepo := rbac.NewRoleRepo(db)
	permRepo := rbac.NewPermissionRepo(db)

	ctx := context.Background()

	// Create roles
	roleAdmin := &entity.SysRole{Code: entity.RoleAdmin, Name: "Admin", Status: entity.StatusEnabled}
	if err := roleRepo.Create(ctx, roleAdmin); err != nil {
		t.Fatalf("Create admin role failed: %v", err)
	}
	roleOperator := &entity.SysRole{Code: "operator", Name: "Operator", Status: entity.StatusEnabled}
	if err := roleRepo.Create(ctx, roleOperator); err != nil {
		t.Fatalf("Create operator role failed: %v", err)
	}

	// Create permissions
	p1 := entity.SysPermission{Code: "report:view", Name: "View Report", Type: entity.PermTypeAction, Status: entity.StatusEnabled}
	p2 := entity.SysPermission{Code: "report:edit", Name: "Edit Report", Type: entity.PermTypeAction, Status: entity.StatusEnabled}
	db.Create(&p1)
	db.Create(&p2)

	// Grant p1 to operator
	if err := permRepo.GrantPermissions(ctx, roleOperator.ID, []uint{p1.ID}); err != nil {
		t.Fatalf("GrantPermissions failed: %v", err)
	}

	// Create users
	adminUser := &entity.SysUser{Username: "admin", Password: "hash", Status: entity.StatusEnabled}
	if err := userRepo.Create(ctx, adminUser, []uint{roleAdmin.ID}); err != nil {
		t.Fatalf("Create admin user failed: %v", err)
	}
	opUser := &entity.SysUser{Username: "operator", Password: "hash", Status: entity.StatusEnabled}
	if err := userRepo.Create(ctx, opUser, []uint{roleOperator.ID}); err != nil {
		t.Fatalf("Create operator user failed: %v", err)
	}

	cache := rbac.NewPermCacheTTL(userRepo, permRepo, 100*time.Millisecond)

	// 1. Admin gets wildcard "*"
	adminAuthz, err := cache.Authorization(ctx, adminUser.ID)
	if err != nil {
		t.Fatalf("admin Authorization failed: %v", err)
	}
	if !adminAuthz.IsSuper() {
		t.Fatalf("admin must have IsSuper true")
	}
	if len(adminAuthz.Codes()) != 1 || adminAuthz.Codes()[0] != "*" {
		t.Fatalf("admin must have [*] codes, got %v", adminAuthz.Codes())
	}

	// 2. Operator gets "report:view"
	opAuthz, err := cache.Authorization(ctx, opUser.ID)
	if err != nil {
		t.Fatalf("operator Authorization failed: %v", err)
	}
	if len(opAuthz.Codes()) != 1 || opAuthz.Codes()[0] != "report:view" {
		t.Fatalf("expected [report:view], got %v", opAuthz.Codes())
	}

	// 3. Update permissions for operator role in DB
	if err := permRepo.GrantPermissions(ctx, roleOperator.ID, []uint{p1.ID, p2.ID}); err != nil {
		t.Fatalf("re-grant failed: %v", err)
	}

	// Still cached before invalidation
	cachedOp, _ := cache.Authorization(ctx, opUser.ID)
	if len(cachedOp.Codes()) != 1 {
		t.Fatalf("cache should still return 1 item before invalidation")
	}

	// InvalidateAll
	cache.InvalidateAll()

	// Now re-fetch
	freshOp, err := cache.Authorization(ctx, opUser.ID)
	if err != nil {
		t.Fatalf("fresh Authorization failed: %v", err)
	}
	if len(freshOp.Codes()) != 2 {
		t.Fatalf("expected 2 items after invalidation, got %v", freshOp.Codes())
	}

	// 4. Test InvalidateUser
	cache.InvalidateUser(opUser.ID)
	reFetched, _ := cache.Authorization(ctx, opUser.ID)
	if len(reFetched.Codes()) != 2 {
		t.Fatalf("expected 2 items, got %v", reFetched.Codes())
	}

	// 5. Test LoadAuthContext
	authCtx, err := cache.LoadAuthContext(ctx, opUser.ID)
	if err != nil {
		t.Fatalf("LoadAuthContext failed: %v", err)
	}
	if authCtx.Username != "operator" || len(authCtx.Roles) != 1 || authCtx.Roles[0] != "operator" {
		t.Fatalf("unexpected authCtx: %+v", authCtx)
	}
}
