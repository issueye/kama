package modules_test

import (
	"testing"

	"kama/backend/pkg/adminserver"
	"kama/backend/pkg/adminserver/builtin/audit"
	"kama/backend/pkg/adminserver/builtin/auth"
	"kama/backend/pkg/adminserver/builtin/preference"
	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/builtin/setting"
	"kama/backend/pkg/adminserver/builtin/setup"

	"bi/internal/apptest"
	"bi/internal/modules"
	"bi/internal/testutil"
)

// TestModelSetMatchesModules 断言 testutil.AllModels() 与各模块声明的实体集合一致：
// 仓储/服务层的内测试用 testutil.OpenSQLite 建表，生产用各模块 Models() 建表，
// 两份清单一旦漂移，症状是某个用例里"表不存在"或"字段缺失"，且只在运行期暴露。
//
// 框架侧清单必须与 adminserver.New 注册的 6 个内置模块逐一对齐
// （app.go 里 audit/setting/preference/rbac/auth/setup 的注册顺序与构造参数），
// 框架没有暴露"枚举已注册模块"的 API，因此这里用同样的构造函数复刻该清单。
func TestModelSetMatchesModules(t *testing.T) {
	builtinModules := []adminserver.Module{
		audit.NewModule(),
		setting.NewModule("bi-test"),
		preference.NewModule(),
		rbac.NewModule(),
		auth.NewModule(),
		setup.NewModule(false),
	}

	declared := make([]any, 0, 16)
	for _, mod := range builtinModules {
		declared = append(declared, mod.Models()...)
	}
	for _, mod := range modules.All(modules.NewOrgUnitGate()) {
		declared = append(declared, mod.Models()...)
	}
	if len(declared) == 0 {
		t.Fatal("未收集到任何模块声明的实体，检查模块清单是否失效")
	}

	apptest.ModelSetMatchesModules(t, declared, testutil.AllModels())
}
