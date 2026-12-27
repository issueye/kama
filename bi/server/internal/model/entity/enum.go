package entity

// 枚举常量集中在此，避免各层散落魔法字面量；取值与 DOC-02 §3.1、DOC-04 §1.2/§1.4/§3.7 一致。

// 权限点类型（sys_permission.type）。catalog 仅作菜单分组无路由，action 同时是接口权限点。
const (
	PermTypeCatalog = "catalog"
	PermTypeMenu    = "menu"
	PermTypeAction  = "action"
)

// 通用启停状态，对应 sys_*/bi_* 的 status int 列（DOC-04 §1.2：1=启用，0=禁用）。
const (
	StatusDisabled int = 0
	StatusEnabled  int = 1
)

// 内置角色 code：builtin=true 禁止删除、code 禁止修改；admin 在权限中间件短路放行。
const (
	RoleAdmin     = "admin"
	RoleDeveloper = "developer"
	RoleViewer    = "viewer"
)

// 受支持的数据源类型（bi_datasource.type）。
const (
	DSMySQL     = "mysql"
	DSPostgres  = "postgres"
	DSSQLServer = "sqlserver"
	DSSqlite    = "sqlite"
	DSHTTP      = "http"
	DSScript    = "script"
)

// 大屏状态机（bi_screen.status）：draft → published → offline → published。
// 仅 published 可被投放页 /screens/{id}/view 访问。
const (
	ScreenDraft     = "draft"
	ScreenPublished = "published"
	ScreenOffline   = "offline"
)

// 画布适配模式（bi_screen.fit_mode）。
const (
	FitScale   = "scale"   // 等比缩放并留白
	FitWidth   = "width"   // 以宽为准
	FitHeight  = "height"  // 以高为准
	FitStretch = "stretch" // 拉伸填满，可能变形
)

// 大屏主题（bi_screen.theme），属于交付内容，独立于后台界面主题。
const (
	ScreenThemeDark  = "dark"
	ScreenThemeLight = "light"
)

// SuperAdminID 内置超管账号 ID，禁止删除与禁用（DOC-04 §3.1）。
const SuperAdminID uint = 1
