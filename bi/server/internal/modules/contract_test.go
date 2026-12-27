// Package modules_test 是 BI 模块装配层的自检：前端契约对齐与实体清单漂移。
//
// 为什么用外部测试包：用例需要 apptest（它会 import internal/modules），
// 若用 package modules 会形成 import cycle；modules_test 与被测包并列，合法且清晰。
package modules_test

import (
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"testing"

	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/contract"

	"bi/internal/apptest"
)

// repoRoot 定位仓库根（判据：存在 frontend/admin-web/src/api）。
//
// 从**本文件路径**向上找而不是从工作目录：apptest.NewApp 会把工作目录切到用例的临时目录
// （种子里的演示数据源用相对路径 data/demo.db），按 cwd 找会直接找不到仓库根。
func repoRoot(t *testing.T) string {
	t.Helper()

	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatalf("无法解析当前测试文件路径")
	}
	dir := filepath.Dir(file)
	for {
		if info, statErr := os.Stat(filepath.Join(dir, "frontend", "admin-web", "src", "api")); statErr == nil && info.IsDir() {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			t.Fatalf("未找到仓库根目录（缺少 frontend/admin-web/src/api）")
		}
		dir = parent
	}
}

// frameworkPendingPaths 登记"框架前端已声明、后端尚未注册"的路径。
//
// 2026-09-24：SSO 三条路径（/auth/providers、/auth/sso/exchange、/auth/sso/logout）已随
// builtin/sso 落地，清单为空。若框架侧再次出现在途缺口，把路径登记在这里并注明原因——
// 这是"显式登记"而不是白名单放行：清单之外的任何新增漂移都会让用例失败。
var frameworkPendingPaths = []string{}

// TestFrontendContractAlignment 是宿主契约自检：前端调用的接口路径与权限码必须都能在后端找到对应实现。
//
// 这两类漂移都不会产生编译期或运行期报错，只在用户点开页面时以 404 或「当前账号没有该页面的访问权限」暴露；
// 本用例把它们前移到 `go test`：
//   - BI 前端（bi/web/src/api）→ 后端路由表：**硬断言**，缺失即失败；
//   - 框架前端（frontend/admin-web/src/api）→ 后端路由表：缺失必须恰好等于 frameworkPendingPaths，
//     否则失败（防止新增漂移被静默放过）；
//   - 两侧的权限码 → 后端权限目录（框架种子 + BI 业务种子写入的 sys_permission.code）：硬断言。
func TestFrontendContractAlignment(t *testing.T) {
	app := apptest.NewApp(t, true)
	root := repoRoot(t)

	engine := app.App.Engine()

	// 1. BI 自有前端的 API 路径必须都有后端路由（框架接管了 auth/RBAC/设置等域，路径不变）。
	biPaths, err := contract.FrontendAPIPaths(filepath.Join(root, "bi", "web", "src", "api"))
	if err != nil {
		t.Fatalf("解析 BI 前端 API 路径失败: %v", err)
	}
	if len(biPaths) == 0 {
		t.Fatalf("未解析到任何 BI 前端 API 路径，检查目录参数是否失效")
	}
	if missing := contract.MissingRoutes(engine, adminserver.APIPrefix, biPaths); len(missing) > 0 {
		t.Fatalf("BI 前端调用了后端未注册的接口路径: %v", missing)
	}

	// 2. 框架前端的 API 路径：只允许已知的框架侧在途缺口。
	frameworkPaths, err := contract.FrontendAPIPaths(filepath.Join(root, "frontend", "admin-web", "src", "api"))
	if err != nil {
		t.Fatalf("解析框架前端 API 路径失败: %v", err)
	}
	frameworkMissing := contract.MissingRoutes(engine, adminserver.APIPrefix, frameworkPaths)
	slices.Sort(frameworkMissing)
	pending := slices.Clone(frameworkPendingPaths)
	slices.Sort(pending)
	if !slices.Equal(frameworkMissing, pending) {
		t.Fatalf("框架前端与后端路由不一致（期望缺失恰好为已知在途集 %v）：实际缺失 %v",
			pending, frameworkMissing)
	}
	if len(pending) > 0 {
		t.Logf("已知框架侧在途缺口（SSO，见 backend/pkg/oidc）：%v", pending)
	}

	// 3. 前端权限码必须都登记在后端权限目录（两侧一并核对）。
	codes, err := contract.FrontendPermCodes(
		filepath.Join(root, "bi", "web", "src", "types", "permission.ts"),
		filepath.Join(root, "frontend", "admin-web", "src", "types", "permission.ts"),
	)
	if err != nil {
		t.Fatalf("解析前端权限码失败: %v", err)
	}
	if len(codes) == 0 {
		t.Fatalf("未解析到任何前端权限码，检查文件参数是否失效")
	}
	catalog, err := contract.PermissionCatalog(app.App.DB())
	if err != nil {
		t.Fatalf("读取后端权限目录失败: %v", err)
	}
	if missing := contract.MissingPermCodes(catalog, codes); len(missing) > 0 {
		t.Fatalf("前端权限码未登记在后端权限目录: %v", missing)
	}
}
