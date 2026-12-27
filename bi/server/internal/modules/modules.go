// Package modules 把 BI 大屏系统的业务域装配成 adminserver 插件模块。
//
// 分工（对齐 docs/plans/2026-09-24-reindeer-framework-extraction-design.md §2）：
//   - 框架（backend/pkg/adminserver）负责进程生命周期、配置、数据库、DI、HTTP 引擎、
//     鉴权中间件，以及 RBAC/偏好/设置/审计/向导/工作台等内置域；
//   - 本包只回答「BI 有哪些业务域、它们需要哪些依赖、挂哪些路由、写哪些种子」；
//   - 域内实现仍在原有的 handler / service / repository / model/entity 分层里（见 AGENTS.md §1.2），
//     本包是这些分层与框架之间唯一的粘合点。
//
// 模块顺序即装配与种子顺序：平台（授权/配额/共享基础设施）必须最先，
// 其后是基础数据（部门/字典/演示账号）、数据域、大屏域、模板域、资源域、公告域。
// 框架内置模块由 adminserver.New 先行注册，因此它们的种子（内置角色与菜单）总是先执行。
package modules

import (
	"github.com/samber/do"

	"bi/internal/config"

	"kama/backend/pkg/adminserver"
)

// hostConfig 取宿主业务配置段。它由 config.Config.BindHostConfig 以**命名服务**登记
// （见 config.HostConfigService）：不能按类型名取，*config.Config 与框架自有的
// *adminserver/config.Config 在 samber/do 里同名。
func hostConfig(i *do.Injector) (*config.Config, error) {
	return do.InvokeNamed[*config.Config](i, config.HostConfigService)
}

// All 返回按依赖顺序排列的 BI 业务模块集合。
//
// orgUnits 是部门归属校验器：框架的用户接口要用它校验 deptId，
// 因此同一个实例既交给 adminserver.Options，也交给基础数据模块回填仓储。
func All(orgUnits *OrgUnitGate) []adminserver.Module {
	return []adminserver.Module{
		NewPlatformModule(),
		NewBasicModule(orgUnits),
		NewDataModule(),
		NewScreenModule(),
		NewTemplateModule(),
		NewAssetModule(),
		NewAnnouncementModule(),
	}
}
