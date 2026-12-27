package adminserver

import (
	"io/fs"
	"strings"

	"github.com/samber/do"

	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/middleware"
)

// HostConfigBinder 由宿主业务配置段**可选**实现：以自身准确类型把配置段登记进 DI 容器。
//
// 为什么必须由宿主自己登记：do.ProvideValue[T] 的服务名取自**静态类型参数** T，
// 而 Options.HostConfig 声明为 any —— 框架代劳只会注册成 `interface {}`，
// 业务模块按具体类型 do.MustInvoke[*Host.Config] 必然取不到值（historical bug：
// bi 启动即报「宿主配置段缺失（Options.HostConfig 未设置）」）。
type HostConfigBinder interface {
	// BindHostConfig 以准确类型登记配置段；失败即启动失败。
	BindHostConfig(i *do.Injector) error
}

// Options 是框架启动配置选项
type Options struct {
	AppName      string // 应用英文标识（如 "reindeer"）
	EnvPrefix    string // 环境变量前缀（如 "REINDEER"，缺省为 AppName 大写）
	DefaultTitle string // 默认应用标题
	ConfigPath   string // 默认配置文件相对路径（缺省为 "configs/config.yaml"）
	EmbedStatic  fs.FS  // 前端 SPA 构建产物嵌入文件系统（可为空）
	AutoRestart  bool   // 是否在向导保存数据库配置后自动自重启（缺省为 true）
	HostConfig   any    // 宿主业务配置扩展；由配置加载器解析并注入 DI（实现 HostConfigBinder 时按准确类型登记）

	// 可选宿主扩展。缺省时仅允许 deptId/serviceId=0，保持通用宿主兼容。
	UserOrgUnitValidator rbac.UserOrgUnitValidator
	PermissionScope      rbac.PermissionScope

	// AccessTokenVerifier 可替换 legacy HS256 验证；权限仍由本地 UserAuthLoader 实时装载。
	AccessTokenVerifier middleware.AccessTokenVerifier

	// MachineToken 非空时，受保护路由额外接受 X-Agent-Token（常量时间比较）作为机器身份。
	// 仅应由 Agent 模式宿主设置：中心 Controller 代理用户请求到 Agent 的业务 API 时，
	// 无法携带中心用户 JWT，需要以机器身份放行；权限检查对机器身份直接放行。
	// 留空表示禁用该通道（默认）。
	MachineToken string
	// MachineTokenFunc 是 MachineToken 的动态版本：每次请求调用一次。
	// 用于运行期切换 Agent 模式的宿主（ops 的 cluster.mode 可热切换）：
	// 仅在当前生效模式为 agent 时返回 token，standalone/controller 返回空。
	// 设置后优先于 MachineToken。
	MachineTokenFunc func() string
}

// normalize 规范化默认选项
func (o *Options) normalize() {
	if o.AppName == "" {
		o.AppName = "admin"
	}
	if o.EnvPrefix == "" {
		o.EnvPrefix = strings.ToUpper(strings.ReplaceAll(o.AppName, "-", "_"))
	}
	if o.ConfigPath == "" {
		o.ConfigPath = "configs/config.yaml"
	}
}
