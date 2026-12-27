# 后端开发计划文档

| 项目 | 内容 |
| --- | --- |
| 文档编号 | DOC-02 |
| 版本 | v2.0（框架化重写） |
| 日期 | 2026-09-24 |
| 上游 | [DOC-01 需求分析](./01-requirements.md) · 契约以 [DOC-04](./04-api-contract.md) 为准 · 红线见 [../AGENTS.md](../AGENTS.md) |
| 模块路径 | `server/`，Go module 名 `bi` |
| 变更摘要 | v1.0 的自建 config/di/migrator/router/auth/rbac 已整体换成共享框架 `backend/pkg/adminserver`；本文档描述**迁移后**的结构，历史任务拆解（B01~B18）保留在 `.work/todo/` 看板中 |

---

## 1. 目标与范围

交付一个可独立运行、可被前端直连的 REST 服务，运行在 kama 共享框架之上：

- **框架提供**：进程生命周期与优雅退出、配置加载（六段 + 宿主扩展段）、数据库打开与迁移、
  DI 容器、Gin 引擎与中间件（recover / request-id / access-log / cors / auth / perm）、
  以及六个内置业务域：`setup`（两步向导）、`auth`（双令牌）、`rbac`（用户/角色/权限/审计/设置/偏好 + `GET /api/dashboard` + 权限缓存）、
  `setting`（`/settings*`、`/features`）、`audit`、`preference`；可选 `builtin/sso`（BI 显式注册，默认关闭）。
- **BI 提供**：七个业务模块——平台域（授权/配额/地图/平台设置 + 共享基础设施）、基础数据（部门/字典）、
  数据域（数据源/数据集/取数）、大屏域（大屏/组件/投放）、模板域、资源域、公告域；
  以及动态数据源连接池与 SQL 安全网关、大屏设计保存的全部领域逻辑。

不在范围内（或已登记顺延，见 [../AGENTS.md](../AGENTS.md) §6）：BI 业务写操作落审计、框架外壳的 i18n、
标签页关闭时的未保存确认、跨宿主空值占位统一。

## 2. 架构总览

### 2.1 分层与依赖方向

框架接管的只是**装配与内置域**；业务域内部的分层与依赖方向不变：

```
        ┌────────────────────────────────────────────────────────────┐
        │ cmd/server/main.go   声明宿主配置段 + 注册模块 + Run         │
        └────────────────────────────────────────────────────────────┘
                                  │
        ┌─────────────────────────▼──────────────────────────────────┐
        │ internal/modules/  ★ 唯一装配点（Module 契约 + do.Provide） │
        │  platform → basic → data → screen → template → asset →     │
        │  announcement（平台域必须最先，它提供共享基础设施与门禁）    │
        └─────────────────────────┬──────────────────────────────────┘
                                  │ 各模块在自己的 RegisterDI 里登记
        ┌─────────────────────────▼──────────────────────────────────┐
        │ transport/http  RegisterXxxRoutes(public, protected, i, perm)│  ← 只处理 HTTP 语义
        │ handler         参数绑定/校验 → 调 service                    │
        ├────────────────────────────────────────────────────────────┤
        │ service         业务规则、事务、授权/取数语义                 │  ← 不 import gin
        ├────────────────────────────────────────────────────────────┤
        │ repository      GORM 查询、分页、唯一性                       │  ← 不含业务规则
        ├────────────────────────────────────────────────────────────┤
        │ model/entity    表映射（PO）· model/types  JSONRaw/JSONMap    │
        └────────────────────────────────────────────────────────────┘
   横切：backend/pkg/{response,errcode,quota,hashx,tokenx,cryptox,pagex,license,logx,idd}
   专用：internal/driver（动态连接池 + SQL 网关）、internal/bizcode（BI 领域错误码）
```

**硬性约束**（评审与自检依据）：

1. `do.Provide` 只允许出现在模块的 `RegisterDI`；禁止新建 `internal/di/` 之类的第二个装配点；
2. `handler` 不得 import `gorm.io/*`，不得写业务判断；响应只走 `response.OK/Created/Fail/FailErr`；
3. `service` 不得 import `github.com/gin-gonic/gin`，上下文统一 `context.Context`；
4. `repository` 只接受 `context.Context` + 显式参数/实体，不接受 `gin.Context`，
   且哨兵错误必须是框架的 `ErrNotFound / ErrDuplicate`（`internal/repository/errors.go` 做别名）；
5. 所有跨层依赖通过构造函数传入；业务包内**禁止** `var db *gorm.DB` 之类的全局变量；
6. `driver` 包是唯一能创建"外部数据源连接"的地方，`service` 只能经 `driver.Manager` 取 `*gorm.DB`；
7. 业务错误码只登记在 `internal/bizcode`；跨服务通用码在 `backend/pkg/errcode`。

### 2.2 框架 / 宿主职责边界

| 能力 | 归属 | 落点 |
| --- | --- | --- |
| 进程生命周期、优雅退出、`ShutdownRegistry` 逆序释放 | 框架 | `adminserver/app.go` |
| 配置加载（六段 + 宿主段 + 覆盖文件 + `BI_*` 覆盖） | 框架 | `adminserver/config`；宿主段由 `internal/config` 声明 |
| 数据库打开、`AutoMigrate`、内嵌 SQLite（引导模式） | 框架 | `adminserver/database` |
| DI 容器与基础单例（cfg / db / tokenManager / featureManager / 宿主配置段 / 工作台贡献者） | 框架 | `adminserver/app.go:Build` |
| Gin 引擎、路径规范、404/405、静态托管（内嵌 dist + 外部目录） | 框架 | `adminserver/engine` |
| 中间件：recover / request-id / access-log / cors / auth / perm | 框架 | `adminserver/middleware` |
| setup / auth / rbac / setting / audit / preference | 框架内置模块 | `adminserver/builtin/*` |
| 用户/角色/权限/审计/设置/偏好页面与认证 store、外壳、标签页、外观 | 框架前端 | `frontend/admin-web` |
| 授权门禁 + 配额门禁 + 列表裁剪 | BI（`platform` 模块实现 `APIGuard`） | `modules/platform.go` + `transport/http/middleware/license.go` |
| 部门/字典（含 `deptId` 归属校验） | BI（`basic` 模块） | `modules/basic.go` + `modules/orgunit.go` |
| 数据源连接池、SQL 网关、数据集与取数、脚本引擎 | BI（`data` 模块 + `driver`/`script` 包） | `modules/data.go` |
| 大屏/组件/投放、模板/组合、素材、公告 | BI | `modules/{screen,template,asset,announcement}.go` |
| OIDC 协议实现 | 框架内置 `sso` 模块（BI 显式注册并翻译配置） | `modules/sso.go` |

### 2.3 模块清单（注册顺序即装配与种子顺序）

| 顺序 | 模块（`Name()`） | 声明文件 | 实体（AutoMigrate） | 种子 | 工作台贡献 |
| --- | --- | --- | --- | --- | --- |
| 1 | `platform` | `modules/platform.go` | 无（授权与平台设置存框架 `sys_setting`） | `SeedBusinessRbac`（BI 权限码/菜单/演示账号） | — |
| 2 | `basic` | `modules/basic.go` | `sys_dept`、`sys_dict_type`、`sys_dict_data` | `SeedBasic`（字典/部门/账号绑定） | — |
| 3 | `data` | `modules/data.go` | `bi_datasource`、`bi_dataset` | `SeedData`（演示数据源/数据集 + demo 库） | `stats.datasources`、`stats.datasets`、`fields.datasourceHealth` |
| 4 | `screen` | `modules/screen.go` | `bi_screen`、`bi_screen_widget` | `SeedScreen`（演示大屏 + 投放令牌） | `stats.screens`、`stats.publishedScreens`、`fields.recentScreens` |
| 5 | `template` | `modules/template.go` | `bi_screen_template`、`bi_widget_composite` | `SeedTemplate`（3 个内置模板） | `stats.templates` |
| 6 | `asset` | `modules/asset.go` | `bi_asset` | 无（素材由使用者上传） | `stats.assets` |
| 7 | `announcement` | `modules/announcement.go` | `bi_announcement` | 无 | `stats.announcements` |
| 显式注册 | `sso`（框架内置） | `modules/sso.go` | `sys_sso_identity_link`、`sys_sso_transaction`、`sys_sso_ticket` | 框架侧 | — |

工作台贡献键与服务端合并规则见 [../AGENTS.md](../AGENTS.md) §4.5；
`data`/`screen`/`template`/`asset`/`announcement` 均以**编译期断言** `var _ dashboard.Contributor = (*xxxModule)(nil)` 钉住契约，
避免贡献静默失效。

### 2.4 模块契约

```go
// 必选：backend/pkg/adminserver/module.go
type Module interface {
    Name() string
    Models() []any
    RegisterDI(i *do.Injector, db *gorm.DB) error
    RegisterRoutes(public, protected *gin.RouterGroup, i *do.Injector, perm PermChecker)
    Seeds(db *gorm.DB) error
}

// 可选扩展
type APIGuard interface{ GuardAPI(i *do.Injector) []gin.HandlerFunc }      // 全局 /api 拦截器（授权/配额门禁）
type Contributor interface{ Contribution(ctx context.Context, limit int) (dashboard.Section, error) } // 工作台贡献
type RootRouteModule interface{ RegisterRootRoutes(r *gin.Engine, i *do.Injector) } // 非 /api 根路由
type Startable interface{ Start() error }                                  // 后台组件（迁移后 BI 未使用）
type MigrationReportable interface{ Migrate(db *gorm.DB) (any, error) }    // 迁移报告（供启动日志/验收）
```

编写约定：

- `Models()` 只声明**本模块**的表；框架表由框架模块声明。新增表必须同步 `internal/testutil/AllModels()`
  （`internal/modules/models_test.go` 会断言两份清单一致）；
- `RegisterDI` 是模块内唯一允许 `do.Provide` 的地方；跨模块依赖用 `do.MustInvoke[T](i)` 取用，
  注册顺序在前者提供、后者消费（`platform` 必须最先）；
- 宿主配置段用 `hostConfig(i)` 助手取（命名服务 `bi.hostConfig`）——**不能按类型名取**：
  `*config.Config` 与框架自有的 `*adminserver/config.Config` 在 `samber/do` 里同名；
- `RegisterRoutes` 只写路由与权限码，业务逻辑在 handler/service；`public` 组不带鉴权（投放、地图配置、公开设置），
  `protected` 组已挂框架鉴权；
- `Seeds` 必须幂等（按 `code` / `username` / `name+parent` 判存在，且存在性检查用 `Unscoped()`——
  唯一索引不随软删释放，只看未删行会让重启 INSERT 撞索引、把启动拖挂）。

### 2.5 启动装配流水线

```
main.go
 ├─ config.Default()                      # BI 宿主段：security / query / map / license / resource / sso
 ├─ modules.NewOrgUnitGate()              # 部门归属校验器（实例先给框架，basic 模块在 RegisterDI 回填仓储）
 ├─ adminserver.New(Options{AppName:"bi", EnvPrefix:"BI_", DefaultTitle, ConfigPath,
 │                         EmbedStatic: static.DistFS(), HostConfig: hostCfg,
 │                         UserOrgUnitValidator: orgUnits})
 │      └─ 注册框架六个内置模块（audit→setting→preference→rbac→auth→setup）
 ├─ app.RegisterModule(modules.NewSSOModule(*hostCfg))
 ├─ app.RegisterModule(mod) × 7           # modules.All(orgUnits)
 └─ app.Run() = Build() + 监听
        Build 步骤（框架）：
        1  加载配置（框架六段 + HostConfigBinder 登记的宿主段；`BI_*` 覆盖）
        2  初始化结构化日志（logx/slog）
        3  打开元数据库（Bootstrap 模式为内存 SQLite）
        4  建立 DI 容器：cfg / ShutdownRegistry / db / tokenx.Manager / feature.Manager / 宿主配置段 / 工作台贡献者
        5  逐模块 RegisterDI（顺序即注册顺序）
        6  汇总各模块 Models() → AutoMigrate（autoMigrate 或 Bootstrap 时）
        7  逐模块 MigrationReportable → 逐模块 Seeds（seed 或 Bootstrap 时）→ LoadAll 特性参数
        8  Gin：全局中间件 → 健康检查 → /api 组（挂 apiGuards）→ 受保护组（Auth）→ 逐模块 RegisterRoutes
           → 根路由 → NoRoute（内嵌/外部静态 + SPA 回退）/ NoMethod → http.Server
        Run：Startable 启动 → 阻塞监听 → 信号触发优雅退出（ShutdownRegistry 逆序 → 关闭 DB）
```

关键时序：`Options.UserOrgUnitValidator` 必须在有数据库之前给出，因此由 `OrgUnitGate` 承接实例、
`basic` 模块在 `RegisterDI` 阶段回填仓储；未回填时按"不存在"处理（失败关闭）。
`platform` 的业务配置校验在**引导模式跳过**，否则初始化向导会被自己挡在门外。

### 2.6 请求生命周期

```
Request → Recover → RequestID → AccessLog → CORS
       → /api 组拦截器（APIGuard，按模块注册顺序）
            ├─ License：白名单放行；无效授权 → B0520；有效则把配额挂入 context（quota.WithLimits）
            └─ quota：命中 quotaResources 的 POST/PUT → 用计数函数表比对授权配额
       → Auth（tokenx 解析 + 权限缓存装载；用户禁用/不存在 → A0200）
       → Perm("bi:dataset:query")（命中任一码放行；超管 `*` 通配）
       → Handler(绑定+校验) → Service(业务/事务) → Repository(GORM) → DB
       → response.OK(c, data) / response.Fail(c, code, ...) / response.FailErr(c, err)
```

### 2.7 统一响应与错误

- `backend/pkg/response`：`OK(c, data)`、`Created(c, data)`、`Fail(c, code, ...Option)`、`FailErr(c, err)`
  （自动识别 `*BizError`，未知错误转 `B0100` 并只把细节写日志，不进响应）；
- `backend/pkg/errcode`：跨服务通用码（A 系认证/权限/参数、B 系服务端）；BI 领域码在 `internal/bizcode`
  （`B0500`~`B0527` 等：数据源/查询/大屏/模板/组合/资源/公告/字典），与 DOC-04 §1.3 一一对应，不得凭空新增；
- `internal/service/errors.go` 把框架的错误助手以 BI 既有名字再导出（`ParamErr` / `NotFoundErr` / `unexpected` 等），
  业务代码不感知框架包路径；`internal/handler/common.go` 同理委托绑定与上下文助手。

## 3. 数据模型

> 表名前缀：框架 `sys_`（8 张）、SSO 模块 `sys_sso_*`（3 张：`sys_sso_identity_link` / `sys_sso_transaction` / `sys_sso_ticket`，
> 默认关闭也会建表）、BI 业务 `sys_dept` / `sys_dict_*` 与 `bi_*`（11 张）。
> 除关联表（见 §3.3）外，所有表内嵌 `Base`（`id, created_at, updated_at, deleted_at(gorm.DeletedAt)`）。
> GORM 默认 `snake_case` 列名，索引通过 tag 声明。JSON 字段用 `internal/model/types` 的 `JSONRaw` / `JSONMap`
> （实现 `driver.Valuer` + `sql.Scanner`，兼容 4 种数据库）。

### 3.1 表清单与关键字段

| 归属 | 表 | 关键字段 | 索引/约束 |
| --- | --- | --- | --- |
| 框架 | `sys_user` | `username, password, nickname, email, phone, avatar, status, dept_id, last_login_at` | `uk_username`；`idx_status` |
| 框架 | `sys_role` | `code, name, remark, sort, status, builtin` | `uk_code` |
| 框架 | `sys_permission` | `parent_id, name, code, type, route, icon, sort, status` | `uk_code`；`idx_parent_id` |
| 框架 | `sys_user_role` / `sys_role_permission` | 关联表 | 联合唯一；**物理删除**（见 §3.2） |
| 框架 | `sys_setting` | `key, value, type(bool/int/string/json), category, description, is_system` | `uk_key`；BI 的授权令牌与平台设置也存这里 |
| 框架 | `sys_audit` | `username, action, detail, ip`（+ 时间戳） | `idx_action` / `idx_username`；只在关键操作（登录/登出/改密/用户/角色/设置/初始化）写入，`detail` 不放请求入参全文 |
| 框架 | `sys_user_preference` | `user_id`（唯一）+ `palette, radius, font, mode, brand, auto, header_height, header_layout` | 外观偏好云端同步（取值由前端常量约束，后端只做白名单校验） |
| 框架（SSO 模块） | `sys_sso_identity_link` / `sys_sso_transaction` / `sys_sso_ticket` | 外部身份绑定、start 事务（state/nonce/PKCE）、一次性 ticket | `idx_user_id`、过期时间索引；ticket 用后即焚 |
| BI | `sys_dept` | `parent_id, name, leader, phone, email, sort, status` | 部门树（`path_name` 是服务层拼的展示字段）；被 `UserOrgUnitGate` 用于校验 `sys_user.dept_id` |
| BI | `sys_dict_type` / `sys_dict_data` | 类型 `name, code, remark, status`；数据项 `dict_type, label, value, sort, remark, status` | 内置字典（性别、是否、大屏主题…） |
| BI | `bi_datasource` | `name, type, host, port, username, password_cipher, database_name, schema_name, file_path, extra_params, status, remark, creator_id` | `uk_name`；`idx_type` |
| BI | `bi_dataset` | `name, datasource_id, sql_text, params_json, fields_json, status, remark, creator_id` | `uk_name`；`idx_datasource_id` |
| BI | `bi_screen` | `name, code, category, width, height, bg_color, bg_image, thumb, fit_mode, theme, refresh_interval, status, publish_at, publish_token, remark, owner_id` | `uk_name`（软删后由 repository 显式校验，见 §3.2）；`idx_status` |
| BI | `bi_screen_widget` | `screen_id, type, name, x, y, w, h, z, locked, hidden, option_json, data_config_json, sort_hint` | `idx_screen_id`；`idx_screen_z` |
| BI | `bi_screen_template` / `bi_widget_composite` | 模板骨架 / 组合组件快照 | `uk_name` |
| BI | `bi_asset` | `name, file_name, kind, mime_type, size, url, creator_id` | `uk_asset_file_name`；素材文件落 `resource.dir` |
| BI | `bi_announcement` | `title, content, scope, screen_ids, bg_color, text_color, font_size, speed, position, sort, start_at, end_at, status, creator_id` | 投放页按 `position` 轮播 |

### 3.2 JSON 字段语义（与 DOC-04 §5 对齐）

- `bi_dataset.params_json`：`[{"name":"year","label":"年份","defaultValue":"2026","required":true}]`
- `bi_dataset.fields_json`：`[{"name":"month","dataType":"TEXT"}]`（保存时由 analyze 推断，可被人工覆盖）
- `bi_screen_widget.option_json`：组件渲染配置，透传
- `bi_screen_widget.data_config_json`：`{kind, value | datasetId, params, mapping, refreshInterval}`

### 3.3 软删除与唯一名

软删除后同名列会撞唯一索引。规则：**唯一性由 repository 显式校验**（`WHERE deleted_at IS NULL`），
数据库层面对 `name` 类字段只建**普通索引**，`username` / `code` 保持数据库唯一（不允许复用）。
种子与仓储的存在性检查一律 `Unscoped()`，避免"重启撞索引"。文档与代码需一致，避免"能创建但 500"。

关联表（`sys_user_role` / `sys_role_permission`）刻意不继承软删基类：软删行会永久占用联合唯一索引，
导致同一授权无法再建，所以取消授权走物理删除。

### 3.4 建表三条硬约束（跨四种方言实测得出，改表结构前必读）

1. **状态/开关列用 Go `int`，不用 `int8`/`bool`。** `int8` 在 PostgreSQL 落成 `smallint`，与 `default`
   字面量组合会触发 `42804` 类型不匹配；`int` 在四端都是纯整数类型，`DEFAULT 1` 永远合法。
2. **带 `default:` 标签的列，零值不落列。** GORM 对声明了数据库默认值的字段，在值为 Go 零值时会省略该列，
   由数据库默认值兜底——于是「禁用（0）」会被写成「启用（1）」。规则：新建记录显式赋非零默认；
   **改状态一律走 `Update("status", v)` 或 `Select("status").Updates(...)`，禁止整行 `Save`**
   （`internal/testutil` 的 `FixUser` 里就有这条的现场证据）。
3. **GORM 自动索引名取字段名，不取 `column` 标签。** `DataSourceID` + `column:datasource_id` 生成的索引名是
   `idx_bi_dataset_data_source_id`（按字段名 snake 化）。索引名参与断言或迁移脚本时，必须以实测名为准。

## 4. 目录与文件清单

```
server/
├── go.mod  go.sum  Makefile  README.md（迁移前口径，见 ../AGENTS.md §6）
├── configs/config.yaml                 # 框架六段 + BI 宿主六段
├── data/                               # SQLite 元数据库 + 演示库（gitignore）
├── cmd/server/main.go                  # 入口：宿主配置段 + 模块注册 + Run
└── internal/
    ├── modules/                        # ★ 装配层
    │   ├── modules.go                  #   All()：模块清单与顺序
    │   ├── orgunit.go                  #   OrgUnitGate（实现框架 rbac.UserOrgUnitValidator）
    │   ├── sso.go                      #   Base OIDC 模块注册与配置翻译
    │   ├── platform.go  basic.go  data.go  screen.go  template.go  asset.go  announcement.go
    │   ├── contract_test.go            #   前端契约自检（API 路径 / 权限码）
    │   └── models_test.go              #   实体清单一致性断言
    ├── config/config.go                # 宿主配置段 + Validate() + BindHostConfig（命名服务）
    ├── transport/http/                 # RegisterXxxRoutes + middleware/license.go（门禁与白名单）
    ├── handler/                        # 参数绑定/统一响应；common.go 委托框架助手
    ├── service/                        # 业务规则与事务；errors.go 别名框架错误助手
    ├── repository/                     # GORM 访问；errors.go 哨兵别名框架实现；user_lookup.go 归属人窄接口
    ├── model/entity/  model/types/     # BI 实体与 JSON 类型
    ├── driver/                         # guard.go（SQL 网关）· manager.go（连接池）· dialect/query
    ├── script/                         # goja 沙箱脚本引擎（内置脚本引擎数据源）
    ├── migrator/                       # seed_biz_rbac / seed_basic / seed_data / seed_screen / seed_template / seed_demo_owner
    ├── bizcode/bizcode.go              # BI 领域错误码
    ├── pkg/filestore  pkg/pubtoken     # 素材落盘、投放令牌
    ├── static/                         # static.go（DistFS / RegistryJSON）+ dist/（构建产物）
    ├── testutil/testutil.go            # ★ 临时库与造数（不依赖 modules）
    └── apptest/app.go                  # ★ 完整应用测试设施（依赖 modules）
```

## 5. 关键实现规范

### 5.1 配置

```yaml
# 框架六段
server:   { host: 0.0.0.0, port: 8099, mode: debug, readTimeout: 15, writeTimeout: 30, shutdownTimeout: 10 }
database: { driver: sqlite, dsn: data/bi.db, maxIdle: 5, maxOpen: 20, maxLifetimeMin: 60,
            logLevel: warn, autoMigrate: true, seed: true }
auth:     { jwtSecret: "change-me-in-prod-please-32chars", issuer: bi, accessTTLMin: 120, refreshTTLHour: 168 }
cors:     { allowAll: false, origins: ["http://127.0.0.1:5181", "http://127.0.0.1:4181"] }
log:      { level: info, format: json }
static:   { enable: false, dir: ../web/dist }      # 迁移后默认走内嵌 dist，此段一般留空
# BI 宿主六段
security: { datasourceKey: "64 位 hex（32 字节）" }
query:    { maxRows: 1000, hardMaxRows: 10000, timeoutSec: 10, cacheTTLSec: 0, poolIdleMin: 5 }
map:      { tiandituToken: "…" }
license:  { publicKey: "" }                        # 空则只认库内 license.publicKey
resource: { dir: data/uploads/asset, maxImageMB: 10, maxMediaMB: 200 }
sso:      { enabled: false, providerID: base, issuer: http://127.0.0.1:7802, clientID: bi,
            redirectURI: http://127.0.0.1:5181/api/auth/sso/base/callback, autoProvision: false }
```

- 环境变量覆盖规则：`BI_` + 路径大写下划线（如 `BI_SERVER_PORT`、`BI_DATABASE_DRIVER`、
  `BI_SECURITY_DATASOURCE_KEY`、`BI_TIANDITU_TOKEN`、`BI_RESOURCE_DIR`）；历史命名用 `env:` 标签锁定；
- `internal/config.Validate()` 校验：`security.datasourceKey` 解码恰为 32 字节、`query` 的行数/超时/池回收、
  `resource.dir` 非空与大小上限为正；**引导模式（`database.driver` 为空）跳过校验**；
- BI 宿主段以**命名服务**（`bi.hostConfig`）登记进容器，避免与框架 `*config.Config` 的类型名冲突。

### 5.2 DI 装配

业务域只在自己的 `RegisterDI(i, db)` 中登记依赖，框架在 `Build()` 里顺序调用。约定：

- 同一类型只能有一个 provider；确有多个时用命名服务（如宿主配置段的 `do.ProvideNamedValue`）；
- 元数据库 `*gorm.DB` 由框架登记；外部数据源**不注册进容器**，由 `driver.Manager` 管理；
- 需要进程退出清理的组件（如 `driver.Manager.CloseAll`）用 `admindi.RegisterShutdown(i, fn)` 登记，
  框架逆序执行；
- 模块可以留存自己构造的仓储/服务引用供 `Contribution` 复用（如 `dataModule.datasources`），
  但不得把它们暴露给其它模块的包。

### 5.3 元数据库

| driver | 实现 | DSN 示例 |
| --- | --- | --- |
| `sqlite` | `github.com/glebarez/sqlite`（纯 Go，无 CGO） | `data/bi.db` |
| `mysql` | `gorm.io/driver/mysql` | `root:pwd@tcp(127.0.0.1:3306)/bi?charset=utf8mb4&parseTime=True&loc=Local` |
| `postgres` | `gorm.io/driver/postgres` | `host=127.0.0.1 user=pg password=p dbname=bi port=5432 sslmode=disable TimeZone=UTC` |
| `sqlserver` | `gorm.io/driver/sqlserver` | `sqlserver://sa:pwd@127.0.0.1:1433?database=bi&encrypt=disable` |

`database.driver` 留空即**引导模式**：框架以内存 SQLite 启动，只跑初始化向导（`/api/setup/*`），
由向导写出数据库配置（`configs/db.generated.yaml`，0600，严禁入库）后自动重启进入正常模式。

### 5.4 动态数据源（`internal/driver`）

```go
type Manager struct{ /* 缓存 map[uint]entry{db,lastUsed,sig} + mutex + janitor */ }
// DB(ctx, ds)  懒建 + 缓存；Invalidate(dsID) 更新/删除时关闭并剔除；CloseAll() 进程退出释放
```

- `sig = hash(type|host|port|user|dbname|filepath|params|cipherVersion)`：口令或地址变更后签名不同 → 自动重建，
  不依赖 `Invalidate` 一定被调用；
- janitor 定时（默认 30s）回收空闲超过 `query.poolIdleMin` 的连接并关闭；连接建立带超时 ping，
  失败返回 `B0500`（`manager_test.go:TestManagerB0500RedactsPassword` 钉住错误信息已脱敏）；
- 数据源类型 6 种（`entity.DS*`）：`mysql` / `postgres` / `sqlserver` / `sqlite` / `http` / `script`。
  `dialect.go` 负责 `BuildDSN` / `RedactDSN` / `Open` / `ListTables` / `Quote`（方言标识符引用）；
  `http.go` 负责 HTTP 数据源的连通性测试、请求执行与列推断；`script` 类型由 `internal/script`（goja 沙箱）取数。

### 5.5 SQL 安全网关（`internal/driver/guard.go`）—— 最高风险点，必须单测覆盖

```go
func Guard(rawSQL string) (string, error)          // 违规返回 B0511 / B0510
func BindParams(sqlText string, params []DatasetParam, values map[string]any) (string, []any, error)
```

规则（顺序执行，全部通过才放行）：

1. 去除首尾空白与末尾 `;`；**若剩余部分仍含 `;`** → 拒绝（多语句）；
2. 去注释（`--…`、`/*…*/`），必须在关键字扫描前完成，防注释藏关键字；
3. 首个单词必须 ∈ `{SELECT, WITH}`；
4. 关键字黑名单按单词边界匹配、忽略大小写（`blockedWords`）：写操作
   `INSERT UPDATE DELETE DROP ALTER CREATE TRUNCATE REPLACE MERGE`、
   权限与执行类 `GRANT REVOKE EXEC EXECUTE CALL SET LOCK SHUTDOWN`、
   导出与攻击面 `VACUUM ATTACH DETACH LOAD OUTFILE DUMPFILE SYSOBJECTS`；
   词前缀黑名单（`blockedPrefixes`）：`XP_` `SP_` `V_` `V$` `SYSCOMMAND`。
   **`INTO` 刻意不拦**：`INSERT INTO` 已被 `INSERT` 拦下，`SELECT ... INTO` 属合法取数场景（写副作用由只读账号兜底），
   而 `INTO OUTFILE` 由 `OUTFILE` 拦截；
5. 字符串/反引号/方括号字面量内的关键字不算违规（`lexSQL` 状态机跳过这些区间）；
6. 行数上限与方言无关：`Manager.EffectiveLimit` 把请求值收敛到 `min(query.maxRows, query.hardMaxRows)`，
   `Execute` **读满 limit 即停、再多探一行**置 `Truncated`（不向用户 SQL 注入 `LIMIT/TOP`）；
   结果逐列手工扫描转 JSON 安全值（`int64` 超 2^53 转字符串）；超时/执行错误映射 `B0513` / `B0514`；
7. 参数绑定：`:name` → 方言占位符（`?` / `$1` / `@p1`），值以驱动参数传递；未声明参数被使用 → `A0100`；
   声明必填但未提供 → `B0512`（`data.missing`）。

单测用例（`guard_test.go:TestGuard` 已逐条落地，改规则必须同步这里与用例）：

```
"SELECT 1"                                   → ok
"  select a from t ;"                        → ok（返回去尾分号的可执行语句）
"SELECT 1; DROP TABLE t"                     → B0511
"WITH x AS (SELECT 1) SELECT * FROM x"       → ok
"UPDATE t SET a=1"                           → B0511
"SELECT '--not-a-comment'"                   → ok
"SELECT 1 /* ; DROP */"                      → ok（注释剥离后无分号）
"select 1 into outfile '/tmp/x'"             → B0511（由 OUTFILE 拦下）
"exec xp_cmdshell 'dir'"                     → B0511
"/*comment*/ DELETE FROM t"                  → B0511（先剥注释再判关键词）
"SELECT ';' AS sep"                          → ok（分号只在字面量内）
"   ;  " / "-- nothing"                      → B0510（空句）
"SELECT id FROM select_tbl"                  → ok（词边界不误伤）
"SELECT * FROM t WHERE a = sp_executesql"    → B0511（词前缀）
":year 未提供"                                 → B0512
"SELECT * FROM t WHERE a = :x OR 1=1"        → 参数以占位符下发，不做字符串拼接
```

### 5.6 口令加密与令牌（框架共享包）

- `pkg/cryptox`：AES-256-GCM，输入 32 字节密钥（配置 hex），密文 `base64(nonce|ciphertext)`；
  `Encrypt/Decrypt` 空串直返空串。BI 在 `platform.RegisterDI` 里构造 `*cryptox.Aead`，
  **构造失败即启动失败**（不把密钥问题留到运行期）；
- `pkg/tokenx`：`*tokenx.Manager[uint]` 由框架按 `auth` 段构造，Access/Refresh 双令牌，
  `token_use` claim 区分用途；业务模块不做令牌解析，只从 `gin.Context` 读框架写入的身份。

### 5.7 鉴权与权限缓存（框架域）

- `middleware.Auth(tokenMgr, permCache)` 解析 Bearer → 装载用户权限集合（内存缓存 60s，key=uid）→
  写入上下文键；用户禁用或不存在 → `A0200`；
- `middleware.Perm(codes...)` 命中任一码即放行；超管权限集合含 `*` 通配（前端 `PERM_WILDCARD` 同源）；
- 权限码两处登记：后端种子（框架 `builtin/rbac/seeds.go` + BI `migrator/seed_biz_rbac.go`）
  与前端 `web/src/types/permission.ts`（框架域另见 `frontend/admin-web/src/types/permission.ts`）；
  不一致由 `internal/modules/contract_test.go` 断言拦下。

### 5.8 授权门禁与配额门禁（`platform` 模块）

- `GuardAPI(i)` 返回 `[middleware.License(svc), quota.Middleware(svc, registry, counters)]`，
  挂在框架 `/api` 组、先于鉴权中间件；白名单与"为什么不能放开 `/api/screens/`"见
  [../AGENTS.md](../AGENTS.md) §1.5；
- 白名单命中的请求不受列表裁剪；其余请求在授权有效时把配额写入 context（`quota.WithLimits`），
  列表接口据此裁剪并在响应里带 `quotaLimit`；
- `quotaCounters` 集中装配注册文件里 7 个配额键的计数函数（业务仓储 `CountAll` / 框架 `UserRepo.CountUsers`）；
  新增受配额资源 = 注册文件 + 本函数 + 契约文档；
- 注册文件 `internal/static/license-registry.json` 随二进制内嵌（`static.RegistryJSON()`），
  解析失败降级为"不限制"并打 warn——服务照常启动。

### 5.9 大屏与组件保存的事务语义

`ScreenService.SaveWidgets(ctx, screenID, req)`：

1. 开启事务；查询现有组件 `map[uint]entity`；
2. 请求项分类：有 `id` → 更新（id 不属于本屏则 `A0100`）；无 `id` → 新增；
3. 现有但未被提交的 → 按 id 批量软删；
4. `z` 由前端给定，后端按提交顺序规范化为 `i+1` 写入（前端原始 `z` 存进 `sortHint`，便于排查层序漂移）；
5. 校验（`WidgetService.Save` + `validateWidgetFields`）：单次 `≤ 128` 个组件；`type` 非空且 ≤ 32 字符（不做枚举，
   前端新增物料不必改后端）、`name` ≤ 64、`x,y ≥ 0`、`w,h ≥ 20`、`option + dataConfig` 合计 ≤ 256KB、
   `id`/`tempId` 不得重复；`dataConfig.kind=dataset` 时 `datasetId` 必须存在且未删除（**存在性校验，不校验权限**，取数时才校验）；
   画布宽高限制在 320–7680；
6. 提交后返回完整组件列表（含 `id` 与 `tempId` 映射）。

### 5.10 种子与幂等

- **框架种子先跑**（注册顺序决定的）：内置角色 `admin` / `operator` / `viewer`、框架域权限码与菜单、
  工作台入口等；BI 的种子只**追加**（`grantMissingPermissions` 不删除既有关联）；
- BI 种子分工：`SeedBusinessRbac`（BI 权限码 `bi:*`、`system:dept`、`system:dict`、`system:platform`
  与菜单、演示账号 `admin/dev/viewer` 及其角色绑定）、`SeedBasic`（字典、部门树、账号部门绑定）、
  `SeedData`（演示 sqlite 数据源 + 内置脚本引擎数据源 + 数据集，必要时自建 `data/demo.db` 与示例表）、
  `SeedScreen`（演示大屏 `demo-overview` 与 8 个组件、投放令牌）、`SeedTemplate`（3 个内置设计模板）；
- **幂等基线**：重复启动不重复插入、不报错；按 `code` / `username` / `name+parent` 判存在且用 `Unscoped()`；
- 演示数据的归属人按用户名 `admin` 解析（超管由向导创建，自增 ID 不保证为 1），取不到回落 0。

## 6. 测试策略

| 层次 | 设施 | 覆盖重点 |
| --- | --- | --- |
| 仓储 / 服务（包内测试） | `internal/testutil`：`OpenSQLite(t)`（临时 SQLite + `AllModels()`）、`FixUser`、`Tables` | 唯一性、软删、分页、事务回滚；SQL 网关 12+ 用例；cryptox/tokenx；`z` 规范化；状态机 |
| 路由 / 鉴权 / 门禁（HTTP 级） | `internal/apptest`：`NewApp(t, seed)` + httptest，`Login` / `AdminToken` / `Do` / `IssueLicense`；`ModelSetMatchesModules` | 登录与越权、授权门禁与白名单、配额拦截与裁剪、投放匿名通道、SPA 托管 |
| 模块装配自检 | `internal/modules/contract_test.go`、`models_test.go` | 前端 API 路径 ⊆ 后端路由；两侧权限码 ⊆ 后端权限目录；框架侧缺口恰好等于已知在途集（当前空集）；实体清单与实际建表一致 |
| 端到端 | `web/scripts/e2e-page-tabs.mjs`（`npm run e2e`，真机 Chrome 18 项断言） | 标签栏语义、筛选 query 往返、窄屏、授权门禁 B0520 与投放白名单 |

```bash
cd server && gofmt -l . && go vet ./... && go test ./...
cd web && npm run typecheck && npm run test && npm run build && npm run e2e
```

> **注意 import 方向**：`testutil` 不依赖 `modules`，`apptest` 依赖 `modules`——
> `repository` / `service` 的包内测试**只能**用 `testutil`，否则形成 import cycle。
> 当前 `go test ./...` 有 1 条已知红灯（405 用例断言 `A0400`、框架回 `A0405`），见 [../AGENTS.md](../AGENTS.md) §6。

## 7. 日志与可观测

- `pkg/logx` 基于 `log/slog`，按 `log.level` / `log.format` 初始化；
- 访问日志由框架中间件输出：`status / method / path / ip / latencyMs / traceId`
  （query 中 `token`、`access_token`、`agent_token` 等敏感键写日志前替换为 `REDACTED`）；
- `GET /healthz` 返回 `{status, version, driver, db, uptimeSec}`；数据库探活失败回 503 + `B0100`（`status=degraded`）；
- 启动日志包含 app 名、环境变量前缀、驱动与是否引导模式；各模块迁移报告（`MigrationReportable`）一并输出；
- 严禁打印：口令、`password_cipher`、完整 JWT、外部数据源 DSN。

## 8. 完成定义（后端 DoD）

1. `cd server && gofmt -l . && go vet ./... && go test ./...` 全绿（当前例外：405 用例，见 §6 与 AGENTS §6）；
2. 空库首启 → 向导/种子就绪 → 前端可完成"建源 → 建集 → 取数"链路；
3. `docs/04-api-contract.md` 与实现一致，`internal/modules/contract_test.go` 通过；
4. 授权门禁与配额门禁对 `/api` 全量生效，白名单行为符合 §1.5；配额裁剪有端到端用例；
5. 三个演示账号的权限矩阵可用；恶意 SQL 全部被拒且日志留痕；
6. 数据源口令出参恒为 `******`，日志无敏感信息；
7. README/AGENTS 与实际端口、命令、账号一致。

## 9. 风险与注意事项

| 风险 | 处置 |
| --- | --- |
| 框架内置域与 BI 业务域边界被模糊（重复实现 RBAC/设置等） | 见 §2.2 边界表；`sys_setting`/`sys_user` 的唯一 owner 是框架，BI 只按窄接口消费 |
| 模块注册顺序错乱（platform 未最先） | `modules.All()` 是唯一清单；跨模块 `do.MustInvoke` 依赖注册顺序，改顺序前先读 §2.5 |
| 契约漂移（前端路径/权限码与后端不一致） | `contract_test.go` 硬断言；改前端必先改契约文档与后端 |
| 配额旁路（复制/导入/从模板派生漏登记） | 注册文件 `quotaResources` 逐条登记，新增创建端点必须同时改注册文件与 `quotaCounters` |
| 列表裁剪对"无授权上下文"安全放行 → 接入缺陷静默 | 以端到端用例验收，不只看代码 |
| SQL Server 标识符大小写与 `encrypt` 默认值导致连接失败 | DSN 模板默认 `encrypt=disable`，生产应启用 |
| GORM `Preload` 关联 N+1 | 列表接口用显式 join 或二次批量查询，禁止循环内查询 |
| 大批量组件保存事务时长 | 单次提交上限 128 个组件（`service.MaxWidgetsPerRequest`），超出返回 `A0100`；单个组件载荷 ≤ 256KB |
| SQLite 并发写锁 `database is locked` | 元数据库连接池收敛；生产建议 MySQL/PG |
| 数值溢出与前端精度 | 取数结果统一手工扫描，`int64` 超 2^53 转字符串（DOC-04 §4.2） |
| 标签页关闭未保存确认缺失 / 业务域审计未接入 | 已登记顺延项，见 [../AGENTS.md](../AGENTS.md) §6 |
