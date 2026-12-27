// Command server 是 BI 大屏系统后端唯一入口。
//
// 进程生命周期、配置、数据库、DI、HTTP 引擎与鉴权中间件都由 adminserver 微内核承担；
// 这里只做两件事：声明 BI 的业务模块，并把宿主配置段与组织单元校验器交给内核。
package main

import (
	"flag"
	"fmt"
	"os"

	"bi/internal/config"
	"bi/internal/modules"
	"bi/internal/static"

	"kama/backend/pkg/adminserver"
)

func main() {
	configPath := flag.String("config", "configs/config.yaml", "配置文件路径")
	flag.Parse()

	// 宿主业务配置段（security / query / map / license / resource）：
	// 与框架共用同一份 config.yaml 与 BI_ 环境变量前缀。
	hostCfg := config.Default()
	// 部门归属校验器：框架的用户接口据此接受/拒绝 deptId（basic 模块在装配期回填仓储）。
	orgUnits := modules.NewOrgUnitGate()

	// OIDC is an explicit host module: it is disabled by default and only becomes
	// reachable after the BI config enables it. Registration is after adminserver.New
	// so shared RBAC/auth services are available, but before BI route modules.
	app := adminserver.New(adminserver.Options{
		AppName:              "bi",
		EnvPrefix:            "BI_",
		DefaultTitle:         "BI 大屏系统",
		ConfigPath:           *configPath,
		EmbedStatic:          static.DistFS(),
		HostConfig:           hostCfg,
		UserOrgUnitValidator: orgUnits,
	})
	app.RegisterModule(modules.NewSSOModule(*hostCfg))

	// 业务模块：平台域（授权/配额/地图/平台设置）→ 基础数据 → 数据 → 大屏 → 模板 → 资源 → 公告。
	for _, mod := range modules.All(orgUnits) {
		app.RegisterModule(mod)
	}

	if err := app.Run(); err != nil {
		fmt.Fprintf(os.Stderr, "BI 大屏系统服务异常退出: %v\n", err)
		os.Exit(1)
	}
}
