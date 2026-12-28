# AGENTS.md · BI 大屏系统 智能体与开发者协作指南

> 本文档是面向 AI 智能体（Agent）及核心开发者的架构全景指南、协作规范与标准化工作流。
> 在对本系统进行任何代码阅读、重构、功能扩展或 Bug 修复之前，**必须严格阅读并遵守本文档中的架构红线、需求管理流程与设计约定**。
>
> 上一层总纲见仓库根 [AGENTS.md](../AGENTS.md)：项目创建要求、工作流规范与总体 UED 规范以它为准。
>
> 迁移基线：BI 后端运行在共享框架 `backend/pkg/adminserver`（微内核 + 模块插件）之上，
> 前端用 `frontend/admin-web`（`<AdminApp />` 声明式装配）。**本文档只描述该结构**；
> 已知缺口与顺延项见 §6。本系统于 2026-12-27 随 kama 从 `aluka_cloud/bi`（BigBI）迁入并更名，
> 历史看板（`.work/todo/`）未随迁。

---

## 1. 核心架构红线（Architectural Invariants）

在修改或扩展本系统时，以下规则为**硬性约束**，任何违反均视为严重违规。

### 1.1 模块契约是唯一装配点

后端的一切装配只发生在 `internal/modules/`：每个业务域实现 `adminserver.Module`
（`Name() / Models() / RegisterDI() / RegisterRoutes() / Seeds()`），由 `cmd/server/main.go`
通过 `app.RegisterModule(...)` 注册。除此之外**没有第二个装配点**：

- **禁止**在 `internal/` 下新建 `di/` 包或任何"容器装配"文件；`do.Provide` 只允许出现在模块的 `RegisterDI`；
- **禁止**业务包内出现全局 `var db *gorm.DB`、全局单例或 `init()` 里的装配副作用；
- 注册顺序即装配、迁移与种子顺序：框架内置域先于宿主模块，宿主模块按 `modules.All()` 的返回顺序
  （platform → basic → data → screen → template → asset → announcement）；**平台域必须最先**
  （它提供 `cryptox.Aead`、`driver.Manager`、`script.Engine`、`SettingStore`、授权与配额门禁）；
- 模块**不得**反向依赖另一个模块的包：跨域取用一律 `do.MustInvoke[*service.Xxx](i)`（容器是唯一中介）；
- 需要"覆盖全部 `/api`、但不隶属任何业务模块"的横切校验时，实现 `adminserver.APIGuard`（见 §4.3），
  **禁止**把授权/配额门禁挂到某个模块自己的路由组上（框架内置路由会成为绕过口子）。

模块契约的完整定义见 [backend/pkg/adminserver/module.go](../backend/pkg/adminserver/module.go)；
可选扩展接口：`APIGuard`（全局拦截器）、`dashboard.Contributor`（工作台贡献）、
`RootRouteModule`（非 `/api` 根路由）、`Startable`（后台组件）、`MigrationReportable`（迁移报告）。

### 1.2 框架负责哪些域，BI 负责哪些域

| 归属 | 内容 |
| :--- | :--- |
| **框架 `adminserver.New` 内置**（`internal/` 里已无对应文件，不要再写第二份） | 进程生命周期与优雅退出、配置加载（六段 + 宿主段）、数据库打开与 `AutoMigrate`、DI 容器、Gin 引擎与中间件（recover / request-id / access-log / cors / auth / perm）、`setup`（两步向导）、`auth`（双令牌登录/刷新/改密/SSO 兑换）、`rbac`（用户/角色/权限/审计/设置/偏好 + 权限 60s 缓存 + `GET /api/dashboard`）、`setting`（`/api/settings*`、`/api/features`）、`audit`、`preference`（`/api/preferences`） |
| **BI 业务域**（`internal/modules/` 的七个模块） | `platform`（授权验签/配额/地图/平台设置 + 共享基础设施 + `APIGuard`）、`basic`（部门/字典 + `UserOrgUnitGate`）、`data`（数据源/数据集/取数）、`screen`（大屏/组件 + 免登录投放）、`template`（设计模板/组合组件）、`asset`（素材）、`announcement`（公告） |
| **BI 显式注册的框架模块** | `adminserver/builtin/sso`（Base OIDC，默认 `sso.enabled=false`）——在 `main.go` 里 `RegisterModule(modules.NewSSOModule(*hostCfg))`，注册时机在框架内置域之后、BI 业务模块之前，**不改变 License/quota 门禁顺序** |
| **框架可选、BI 未启用** | `adminserver/builtin/license`（通用产品授权模块）。BI 的授权是领域自有实现（Ed25519 验签 + 配额 + 指纹），走 `platform` 模块，不要误引框架的 license 模块 |

框架侧的共享能力已收敛为 `backend/pkg`（`response` / `errcode` / `quota` / `hashx` / `tokenx` / `cryptox` / `pagex` / `license` / `logx` / `idd` / `gormx` / `dbcfg`）。
BI 侧保留的"本地再导出"是**有意的薄桥**，不许加逻辑：
`internal/service/errors.go`（别名 `adminserver/service`）、`internal/repository/errors.go`（哨兵别名框架 `ErrNotFound/ErrDuplicate`）、
`internal/handler/common.go`（委托 `adminserver/handler` 的绑定与上下文助手）。

### 1.3 业务包内分层仍然强制

框架接管的是**装配与内置域**，不是业务域的分层。`internal/` 下仍然：

```
transport/http (路由/中间件) ──> handler (参数绑定/响应包装) ──> service (业务规则/事务) ──> repository (GORM 查询) ──> model/entity
```

1. `handler` **严禁 import `gorm.io/*`**，严禁写 SQL；响应只走 `response.OK/Created/Fail/FailErr`；
2. `service` **严禁 import `github.com/gin-gonic/gin`**，上下文只接受标准 `context.Context`；
3. `repository` 是**唯一**允许触碰 GORM 的层，只通过 `ErrNotFound / ErrDuplicate` 与上层通信
   （哨兵必须是框架的同一批值，本地再 `errors.New` 一份会导致 `errors.Is` 永不命中，全部翻译成 `B0100`）；
4. 业务错误码只登记在 `internal/bizcode`（BI 专属 `B0500`~`B0527` 等；跨服务通用码在 `backend/pkg/errcode`）；
5. `driver` 包是唯一能建立**外部业务数据源**连接的地方，service 只能经 `driver.Manager` 取池化连接。

### 1.4 接口契约先行 + 契约自检

- **唯一事实源**：[docs/04-api-contract.md](docs/04-api-contract.md)。任何新增/修改接口（路径、入参、出参、错误码、权限码）
  **必须先改契约文档，再改代码**；实现与契约不一致一律按 bug 处理。
- **统一响应包**：控制面接口恒为 `{ code, message, data, traceId }`；数据面例外见根总纲 §2.1。
- **契约自检是 `go test` 的一部分**：`internal/modules/contract_test.go` 会断言
  ① `bi/web/src/api` 里出现的接口路径都能在后端路由表里找到；
  ② `bi/web/src/types/permission.ts` 与 `frontend/admin-web/src/types/permission.ts` 的权限码都已登记进后端权限目录（`sys_permission.code`）；
  ③ 框架前端（`frontend/admin-web/src/api`）与后端路由的差集**必须恰好等于**该文件里的 `frameworkPendingPaths`（当前为空集）——
  新增框架侧调用而没实现后端路由时会直接红。
  **前端改了 API 路径/权限码而没动后端，只有这条用例会告诉你。**

### 1.5 授权门禁（License）与配额门禁（quota）

- 两个门禁都由 `platform` 模块经 `APIGuard` 挂在**框架的 `/api` 组上**，因此对全部 `/api` 路由生效
  （含框架内置的 `/api/users`、`/api/auth/*`），且**早于鉴权中间件**。
- 白名单（`internal/transport/http/middleware/license.go` 的 `LicenseWhitelist`，改动前先想清楚绕过面）：
  `/api/auth/`、`/api/settings/public`、`/api/settings`、`/api/license`、`/api/publish/`、`/api/setup/`、`/api/features`、`/api/preferences`。
  其中 `/api/publish/` 精确到该前缀，**绝不能放开 `/api/screens/`**（那会让全部大屏写接口绕过授权）。
- 配额门禁按 `internal/static/license-registry.json` 的 `quotaResources` 拦创建类请求（7 个配额键：screen / template / composite /
  datasource / dataset / member / announcement）；计数函数表集中在 `modules/platform.go:quotaCounters`，
  **新增受配额资源 = 改注册文件 + 改 `quotaCounters` + 先改契约文档**；复制/导入/从模板派生这类旁路创建端点同样必须登记。
- 列表裁剪走 `quota.ClipPage`（经 `quota.WithLimits` 上下文）；**对"无授权上下文"是安全放行**，
  因此接入验收必须靠端到端用例，不能只看代码。
- 前端对应物：`web/src/components/auth/RequireLicense.tsx`（`AdminApp` 的 `shellGuard`，未授权把管理端拦到
  `/system/platform`）、`web/src/components/biz/QuotaHint.tsx`（"已按授权上限显示前 N 条"）。

### 1.6 数据库与 SQL 安全网关红线

1. **绝对禁止 SQL 拼接**：自定义 SQL 的命名参数 `:name` 必须且只能通过
   [driver.BindParams](server/internal/driver/guard.go) 转成底层驱动的原生占位符（`?` / `$1` / `@P1`）下发；
   任何 `fmt.Sprintf` 拼 SQL 均严格禁止；
2. **只读白名单**：执行在外部业务库上的 SQL 必须先过 [driver.Guard](server/internal/driver/guard.go) 的词法去注释与关键字检查，
   严格限制以 `SELECT` 或 `WITH` 开头，严禁多语句分号 `;`；
3. **全链路口令脱敏**：数据源口令经 AES-256-GCM 加密落库（`password_cipher`）；出参恒为 `******`，
   更新时传 `******` 表示不变更；**任何日志严禁打印明文口令、密文或 DSN**。

### 1.7 前端设计器与坐标计算红线

1. **逻辑坐标与视口缩放隔离**：
   - 组件内部拿到的是未缩放的逻辑像素（如 1920×1080 下的 `left: 100, top: 200, width: 400, height: 300`）；
   - 屏幕适配与设计器缩放**完全由最外层画布的 CSS `transform: scale(displayScale)` 承担**；
   - 所有鼠标 Pointer 计算必须经 [geometry.ts](web/src/editor/geometry.ts) 的 `toLogical` 先除以 `displayScale`，
     **严禁混用屏幕像素与逻辑像素**；
2. **拖拽性能与状态隔离**：拖拽/缩放过程中只更新局部临时状态 `previewRects`，**严禁每帧向 store 推历史快照**；
   仅在 `pointerup` 时原子 `commitPreview` 并产生单步历史。
3. **外壳归框架**：管理端登录/向导/侧栏/标签页/主题外观/个人中心/系统管理页由 `@aluka/admin-web` 提供，
   宿主只声明路由与插槽（见 §3.2）。新增业务页面**只允许**改 `web/src/App.tsx` 的路由声明与 `web/src/pages/`，
   **禁止**重建 `layouts/`、`router/`、`pages/login/` 之类的自建外壳。

### 1.8 视觉与交互规范

**视觉与交互细则一律以仓库级规范 [docs/05-ued-spec.md](../docs/05-ued-spec.md)（DOC-05）为准**——
该规范原在 `bi/docs/`，已上移为**仓库级通用规范**，BI 大屏系统是它的首个落地方与标杆：
只用语义 token（禁止裸色值、`text-gray-*`、`rounded-2xl`、渐变、emoji 图标）；
基础控件一律走 `frontend/chestnut`；表格操作列走 `RowActions` 收敛；分栏走 `SplitPage` 元语；
提测前跑 DOC-05 §15.2 的视觉自检命令。

### 1.9 Base OIDC / License 边界

- BI 的 OIDC 宿主配置是 typed `SSOCfg`（YAML `sso:` + `BI_SSO_*`），由 `main.go` 显式注册共享
  `adminserver/builtin/sso` Module；默认 `enabled=false`、Base issuer `http://127.0.0.1:7802`、client `bi`、
  回调 `http://127.0.0.1:5181/api/auth/sso/base/callback`、`AutoProvision=false`、默认角色不得 `admin`。
- Base client 必须登记上述 `client_id`、redirect URI 与精确 Origin；BI dev/preview 为 `5181/4181`，
  CORS 关闭 `allowAll`，只允许这两个 Origin。
- 前端只把 callback URL 的短时 ticket 交给共享 auth store 兑换 BI 本地 access/refresh；
  **禁止**把 IdP token 写入业务 API 或 URL；`/sso/callback` 必须防 StrictMode 重复兑换，登录页保留本地账号 fallback。
- SSO 成功不绕过 License 门禁、RBAC、quota Guard；外部 group 只能经显式映射进入本地角色；
  机器投放令牌仍只走 `/api/publish/**`，与用户 SSO 分离。

---

## 2. 需求规划先行 + 任务清单闭环

当接收到**新功能需求、架构重构、组件扩展或重大 Bug 修复**时，必须严格遵循以下流程：

```mermaid
flowchart TD
    Req[接收需求 / 变更请求] --> Step1[步骤 1: 需求深度分析与技术规划]
    Step1 --> Step2[步骤 2: 创建/更新 .work/todo/YYYYMMDD/TODO.md]
    Step2 --> Step3[步骤 3: 划分里程碑并新建 TODO-00X.md 阶段文档]
    Step3 --> Step4[步骤 4: 拆解详细的原子待办列表 TODO Checklist]
    Step4 --> Step5[步骤 5: 执行编码与自动化验证测试]
    Step5 --> Step6[步骤 6: 状态双向回填与里程碑关闭]
```

### 2.1 步骤 1：需求深度分析与技术规划（Plan First）
- **严禁盲目直接修改代码**：先做技术调研与方案规划；
- **梳理影响面**：核对需求落在哪个模块（`internal/modules/<域>.go`）、涉及哪些文件与数据模型、是否触及门禁/白名单/配额键；
- **契约对齐**：涉及 API 路径、入参、出参结构、权限码变化时，**先在 `docs/04-api-contract.md` 定义**。

### 2.2 步骤 2：建立当天任务总览（`TODO.md`）
- 任务目录固定为 `.work/todo/<当天日期8位数字>/`（如 `.work/todo/20260924/`）；
- `TODO.md` 记录：总体进度统计（后端/前端/综合）、里程碑列表、分类任务清单与状态列（`☐ 待办` / `☑ 完成日期`）。

### 2.3 步骤 3：定义里程碑并创建 `TODO-00X.md`
- 每个里程碑一份阶段任务书，必须具备：
  1. **阶段元数据**：标题、上游依据、交付目标、当前状态；
  2. **范围裁定**：本期交付范围、非本期顺延项（顺延项要写"原因 + 去向"）；
  3. **验收标准（DoD）**：可客观判定的条件（测试命令、实机场景）。

### 2.4 步骤 4：制定原子待办列表
- `- [ ] 任务描述`，标明涉及文件路径与自验命令；按逻辑领域分组。

### 2.5 步骤 5 & 6：编码推进、验证与状态回填
1. **按序推进**，每完成一组即跑对应测试；
2. **自动化验证**：后端 `gofmt -l . && go vet ./... && go test ./...`；前端 `npm run typecheck && npm run test`；
   涉及外壳/标签/门禁时加 `npm run e2e`；
3. **实时回填**：`TODO-00X.md` 勾 `- [x]`，`TODO.md` 回填 `☑ YYYY-MM-DD` 并刷新百分比；**未经验证的工作不得勾选**；
4. **里程碑关闭**：DoD 全部达成后才关闭。

---

## 3. 代码库核心地图

### 3.1 后端关键目录（`server/`）

| 目录/文件 | 核心职责 |
| :--- | :--- |
| `cmd/server/main.go` | 唯一入口（约 35 行）：声明宿主配置段与组织单元校验器 → `adminserver.New(...)` → 注册 SSO 与七个业务模块 → `app.Run()` |
| `internal/modules/` | ★ **模块装配层**（唯一允许 `do.Provide` 的地方）：`modules.go`（顺序与 `All()`）、`orgunit.go`（`OrgUnitGate`）、`sso.go`；每域一个文件声明 `Models/RegisterDI/RegisterRoutes/Seeds`，并按需实现 `GuardAPI` / `Contribution` |
| `internal/config/` | BI 业务配置段（`security/query/map/license/resource/sso`）+ `Validate()` + `BindHostConfig`（命名服务 `bi.hostConfig`，避开与框架 `*config.Config` 同名） |
| `internal/transport/http/` | 各域路由注册函数 `RegisterXxxRoutes(public, protected, i, perm)`；`middleware/license.go` 是授权门禁与白名单 |
| `internal/driver/` | `guard.go` 词法级 SQL 安全网关与 `:name` 参数绑定；`manager.go` 动态多数据源连接池（指纹失效重建 + Janitor 回收） |
| `internal/migrator/` | BI 幂等种子：`seed_biz_rbac.go`（BI 权限码/菜单/演示账号）、`seed_basic.go`（字典/部门/账号绑定）、`seed_data.go`（演示数据源与数据集 + demo 库）、`seed_screen.go`（演示大屏）、`seed_template.go`（3 个内置模板）、`seed_demo_owner.go`（归属人解析） |
| `internal/model/entity/` | BI 业务实体（`sys_dept/sys_dict_*`、`bi_*` 共 11 张）；框架实体在 `backend/pkg/adminserver/model/entity`（`sys_*` 8 张），SSO 实体在 `backend/pkg/adminserver/builtin/sso/model.go`（`sys_sso_*` 3 张，随 SSO 模块注册一并迁移） |
| `internal/model/types/` | 跨 4 种数据库兼容的 `JSONRaw` / `JSONMap` |
| `internal/service/` | 业务规则与事务（大屏保存 Diff、发布状态机、取数与脚本、授权验签、地图、资源落盘）；`errors.go` 是框架错误助手的薄桥 |
| `internal/handler/` | 参数绑定与统一响应；`common.go` 委托框架的上下文与绑定助手 |
| `internal/repository/` | GORM 数据访问；`errors.go` 哨兵别名框架实现 |
| `internal/bizcode/` | BI 领域错误码（`B0500`~`B0527` 等），不入公共 `errcode` |
| `internal/static/` | `//go:embed all:dist` 前端产物（`DistFS()` 交给框架托管）+ 内嵌 `license-registry.json`（`RegistryJSON()`） |
| `internal/testutil/` | ★ 仓储/服务层测试设施：`OpenSQLite(t)` 临时库、`AllModels()`、`FixUser`、`Tables`（**不依赖 modules，避免 import cycle**） |
| `internal/apptest/` | ★ 完整应用测试设施：`NewApp(t, seed)`（内核 + 全部模块 + httptest）、`Login/AdminToken/Do/IssueLicense`、`ModelSetMatchesModules` |

### 3.2 前端关键目录（`web/src/`）

| 目录/文件 | 核心职责 |
| :--- | :--- |
| `main.tsx` | 入口：`BrowserRouter` + `setTokenStorageKey('bi.token')` + `setCollapseStorageKey('bi.sidebar.collapsed')`；样式引入顺序 `tokens.css` → `index.css` |
| `App.tsx` | ★ 声明式装配 `<AdminApp>`：`routes`（外壳内业务页）、`standaloneRoutes`（全屏设计器/预览/匿名投放/错误页）、`shellGuard`（`RequireLicense` + `UnsavedGuard`）、`systemPages`（用户/角色/权限三页覆盖为 BI 自有实现）、`topbarExtra`（语言切换）、`defaultDbName="bi"`；`/login` 与 `/sso/callback` 走 BI 自有页面 |
| `components/auth/RequireLicense.tsx` | 授权门禁守卫：未授权（且不在 `/system/platform`）重定向到平台设置页 |
| `components/biz/` | `UnsavedGuard.tsx`（脏页离开守卫）、`LanguageSwitch.tsx`（顶栏语言切换插槽）、`GlobalLoading.tsx`、`QuotaHint.tsx` 及业务组件 |
| `api/` | BI 业务域接口（`screen/datasource/dataset/template/composite/asset/announcement/dept/dict/license/map/setting/dashboard/sso`）+ `http.ts`（框架薄桥）|
| `editor/` | 设计器内核：`Canvas.tsx`、`WidgetFrame.tsx`、`WidgetPanel.tsx`、`ConfigPanel.tsx`、`ContextMenu.tsx`、`geometry.ts`、`history.ts`、`useDragResize.ts`、`keys.ts`、`groups.ts` |
| `widgets/` | 物料体系：`registry.tsx` + `registry-core.tsx`、`types.ts`、`render/`（`WidgetRenderer`、`EChart`）、`adapters/`（`toChartData`）、`impl/<type>/` |
| `pages/` | `dashboard/`（单 `GET /api/dashboard`）、`bi/`（screen-list、designer、screen-view、datasource、dataset、dataset-edit、template、composite、asset、announce）、`system/`（user/role/permission/dept/dict/platform）、`auth/`（LoginPage、SsoCallbackPage）、`error/` |
| `store/` | `auth.ts`（框架桥）、`license.ts`、`settings.ts`、`unsaved.ts`、`editor.ts` |
| `hooks/` | `usePermission`/`useRequest`/`useDebounce`/`useLatest`（框架桥）、`useWidgetData`、`useListQuery`/`listQuery`、`useUnsavedChanges`、`useLeaveConfirm`、`useCountUp` |
| `types/` | 与 DOC-04 逐字段对齐的类型 + `permission.ts`（权限码，必须与后端种子一致） |

> 迁移时删除的自建外壳（**不要再恢复**）：`src/router/{index.tsx,guards.tsx,menu.ts}`、`src/layouts/*`、
> `src/pages/login/*`、`src/api/{auth,preference}.ts`、`src/utils/{appearance_sync,storage}.ts`、`src/types/{auth,preference}.ts`。
> 保留的宿主件：`src/router/publishToken.ts`（含 `publishToken.test.ts`）。

---

## 4. 核心机制工作流程

### 4.1 启动装配流水线

```
main.go
 ├─ config.Default()                     # BI 宿主段（security/query/map/license/resource/sso）
 ├─ modules.NewOrgUnitGate()             # 部门归属校验器（先给实例，basic 模块稍后回填仓储）
 ├─ adminserver.New(Options{...})        # 框架：注册 audit/setting/preference/rbac/auth/setup 六个内置域
 ├─ app.RegisterModule(NewSSOModule(cfg))# Base OIDC（默认关闭；显式注册以保证契约自检无缺口）
 ├─ app.RegisterModule(mod) × 7          # platform→basic→data→screen→template→asset→announcement
 └─ app.Run()
        ├─ Build(): 加载配置(框架六段+宿主段, BI_* 覆盖) → 结构化日志 → 打开元数据库
        │            → DI 容器（cfg/db/tokenMgr/featMgr/宿主配置段/工作台贡献者）
        │            → 逐模块 RegisterDI → 逐模块 Models() AutoMigrate
        │            → 逐模块 MigrationReportable → 逐模块 Seeds（框架内置先跑）
        │            → Gin 引擎 + 全局中间件 + /api 组（APIGuard 拦截器先于 Auth）
        │            → 逐模块 RegisterRoutes → 根路由 → NoRoute/NoMethod → http.Server
        └─ Run(): Startable 模块启动 → 阻塞监听 → 信号触发优雅退出（ShutdownRegistry 逆序释放）
```

配置与校验要点：BI 宿主段由 `internal/config` 的 `Validate()` 校验，**引导模式（`database.driver` 为空）跳过校验**
（否则初始化向导会被自己挡在门外）；`security.datasourceKey` 必须是 64 位 hex（AES-256 的 32 字节）；
`server.port` 必须落在 1–65535（0 不再表示随机端口）；环境变量前缀 `BI_`。

### 4.2 请求生命周期

```
Request
 → Recover → RequestID → AccessLog → CORS
 → /api 组拦截器（APIGuard，按模块注册顺序）
      ├─ License 门禁：白名单放行；无有效授权 → B0520；
      │                有效则把生效配额挂入 context（quota.WithLimits）
      └─ quota 门禁：命中 quotaResources 的 POST/PUT → 计数据此比对授权配额
 → Auth（框架双令牌解析 + 权限缓存装载）
 → Perm(perm("bi:screen:update"))（框架权限中间件，超管走 "*" 通配）
 → Handler(绑定/校验) → Service(业务/事务) → Repository(GORM) → DB
 → response.OK / response.Fail / response.FailErr（统一响应包）
```

### 4.3 授权门禁与配额门禁的挂载点

`platformModule` 实现 `adminserver.APIGuard`，`GuardAPI(i)` 返回
`[middleware.License(licenseSvc), quotaGateAfterAuthProbe(quota.MiddlewareWithOptions(...))]`；
框架在 `Build()` 里把返回的中间件挂到 `/api` 组、且**早于鉴权中间件**——
这是"无授权时用户仍要能登录、能导入授权"的前提，也是框架内置路由同受管控的原因。
配额门禁 **fail-closed**（注册表/计数异常拒绝创建，`license.quotaDegraded` 显式开启才应急放行）；
白名单路径与未登录请求跳过计数（只回鉴权错误，不泄露配额信息）；
命中规则的请求「计数→判定→创建」串行化防 TOCTOU。生效配额按签发语义合并版本预设
（`license.quotaShadow` 回滚影子旧行为），剩余配额与功能键由 `service/entitlement.go` 判定点执行。

机器指纹校验默认宽限模式（`license.fingerprintEnforce=false`：不匹配/未绑定只告警、
状态页明示，不拒绝），切 `true` 后不匹配与空指纹一律拒绝且导入预检不落库（决策 D1）；
载荷无永久不绑机标记，强制模式下不绑机授权无法表达。

配额计数函数表在 `quotaCounters`（`sync.Once` 惰性装配，此时各模块仓储已就绪）：
`screen/template/composite/datasource/dataset/announcement` 走各业务仓储的 `CountAll`，
`member` 走框架 RBAC 用户仓储的 `CountUsers`；缺失仓储不登记计数，门禁 fail-closed 拒绝该资源创建。

### 4.4 SQL 安全网关（SQL Guard）执行管道

```mermaid
flowchart TD
    RawSQL[用户自定义 SQL] --> Trim[去除首尾空白与尾部分号]
    Trim --> Lex[lexSQL 状态机分析]
    Lex -->|剥离单行/多行注释| Cleaned[Cleaned SQL]
    Lex -->|字符串/反引号字面量打空格掩码| Masked[Masked SQL]
    Masked --> CheckSemi{是否包含多余分号?}
    CheckSemi -->|是 (多语句)| Reject1[拒绝: B0511]
    CheckSemi -->|否| CheckHead{是否以 SELECT 或 WITH 开头?}
    CheckHead -->|否| Reject2[拒绝: B0511]
    CheckHead -->|是| CheckBlacklist{是否命中危险关键字/前缀?}
    CheckBlacklist -->|是| Reject3[拒绝: B0511]
    CheckBlacklist -->|否| Bind[BindParams: :name 转占位符]
    Bind --> Exec[通过 GORM/底层驱动以参数化方式安全执行]
```

### 4.5 工作台（`GET /api/dashboard`）

端点在框架 `builtin/rbac`（权限码 `dashboard`）：框架字段（`stats.users/roles/audit/loginToday`、`recentAudit`）
+ 各业务模块经 `dashboard.Contributor` 贡献的字段
（`data` → `stats.datasources/datasets` + `fields.datasourceHealth`；`screen` → `stats.screens/publishedScreens` + `fields.recentScreens`；
`template` → `stats.templates`；`asset` → `stats.assets`；`announcement` → `stats.announcements`）在**服务端合并为一次响应**。
缺席语义：`stats` 是 map 并集，**键可能不存在**（模块未注册或统计失败），前端按 `—` 展示，不得当 0。

### 4.6 插件化新增图表组件的标准流程

1. **创建组件实现目录**：`web/src/widgets/impl/<type>/`；
2. **定义组件规格**：`index.tsx` 导出 `<type>Def: WidgetDef`（`type`、默认 `size`、`slots`、`defaults()`、`Render`，可选 `Config`）；
3. **注册**：在 [web/src/widgets/registry.tsx](web/src/widgets/registry.tsx) 中 `import` 该 `WidgetDef` 并追加一行
   `registerWidgetDef(<type>Def)`（注册表实现与查询 API 在 `registry-core.tsx`，不要在那里 import 组件实现，否则会形成循环依赖）；
4. **适配数据结构**：特殊结构在 [web/src/widgets/adapters/toChartData.ts](web/src/widgets/adapters/toChartData.ts) 补转换分支与单测。

---

## 5. 开发、测试与打包指令速查

### 5.1 本地验证（提交前必跑）

```bash
# 后端：格式 → 静态检查 → 全量测试（含前端↔后端契约自检、模块实体清单一致性）
cd server && gofmt -l . && go vet ./... && go test ./...

# 前端：类型检查 → 单测 → 构建（构建产物直接写进 server/internal/static/dist）
cd web && npm run typecheck && npm run test && npm run build

# 端到端（真机 Chrome / CDP；会自建临时库与自签授权，不碰本地库）
cd web && npm run e2e        # 前置：先跑 npm run build
```

- **两套测试设施的分工（重要）**：`internal/testutil` 只给临时库与造数助手，**不依赖 `internal/modules`**；
  `internal/apptest` 会 import `internal/modules`，因此**不能**被 `repository` / `service` 的内测试引用（import cycle）。
  需要完整路由与鉴权的用例用 `apptest.NewApp(t, true)`；只需要库的用 `testutil.OpenSQLite(t)`。
- `internal/modules/models_test.go` 断言 `testutil.AllModels()` 与"框架六个内置模块 + BI 七个模块"声明的实体集合一致，
  **加表必须同时改模块 `Models()` 与 `testutil.AllModels()`**。
- e2e 脚本：`web/scripts/e2e-page-tabs.mjs`（18 项断言），覆盖标签栏语义、筛选 query 往返、窄屏、
  以及授权门禁与白名单的 HTTP 级不变式；环境变量 `BI_E2E_PORT`（默认 18080）、`BI_E2E_CHROME`、`BI_E2E_KEEP=1`。

### 5.2 一键全量打包（单二进制独立运行）

```bash
# Windows
pwsh -File ./scripts/build.ps1

# Linux / macOS / Git Bash
bash ./scripts/build.sh
```

产物输出到根目录 `bin/bi.exe`（或 `bin/bi`）。脚本先 `npm run build`（vite 直接清空并重写
`server/internal/static/dist`）再 `go build`，**因此不存在"手动复制 web/dist"这一步**；
构建后会补回被 `emptyOutDir` 清掉的 `dist/.gitkeep`（`go:embed all:dist` 在空目录上会编译失败）。

### 5.3 本地开发

```bash
# 后端 :8099（工作目录须为 server/）
cd server && go run ./cmd/server -config configs/config.yaml

# 前端 dev :5181（/api 代理到 127.0.0.1:8099）
cd web && npm run dev
```

修改了 `frontend/chestnut` 或 `frontend/admin-web` 之后，必须在 `bi/web` 重装本地副本：
`rm -rf node_modules/chestnut node_modules/@aluka/admin-web && npm i`（`.npmrc` 的 `install-links=true` 是复制安装）。

---

## 6. 已知缺口与顺延项（写代码前先读）

| # | 现状 | 归口 |
| :--- | :--- | :--- |
| 1 | BI 业务三域（screen/datasource/dataset）写操作已接入框架审计（P2-4，`Act*` 在 `internal/service/audit.go`，操作者经 handler `auditCtx` 注入 context）；其余域（template/asset/announcement/widget）写审计未补 | 逐域补 `Act*` 常量与审计调用；前端 `AUDIT_LABEL` 在框架 `frontend/admin-web/src/pages/shared.tsx`，bi i18n `auditAction` 同步 |
| 2 | 标签页**关闭时**的未保存确认缺失：`UnsavedGuard` 只能拦链接点击与 `beforeunload`（框架用 `BrowserRouter`，`useBlocker` 不可用） | 需框架在 chestnut `PageTabs` 提供关闭钩子 |
| 3 | 框架外壳（侧栏/标签/系统页）文案为中文、不做 i18n；BI 业务页保留中英双语，菜单标题来自后端 `sys_permission.name` | 框架侧 i18n 另立阶段；语言切换经 `topbarExtra` 插槽保留 |
| 4 | 空值占位不统一：`web/src/utils/format.ts` 与框架一致用 `-`，DOC-05 要求 `—`（em dash） | 跨宿主整改项，改则一起改 |
| 5 | 遗留配置键：`configs/config.yaml` 里的 `server.externalURL` 在框架配置结构中**不存在**（无作用） | 可从模板中移除 |
| 6 | `server/README.md` 与 `server/scripts/smoke_test.sh` 仍是迁移前口径（默认 `:8080`、`static.dir` 托管 `web/dist`），未随框架切换复验 | 以本文件与根 `README.md` 为准；复验后再更新 |
| 7 | 配额键常量已从共享内核下沉到 `internal/service/license.go`（`quotaKeyScreen` 等 6 个）：内核不再内置任何产品白名单，产品差异只在 `license-registry.json` | 新增受配额资源时在此处加常量并同步注册文件 |

---

## 7. Agent 编码与审查自检清单

提交前逐条核对：

- [ ] 是否已在 `.work/todo/<YYYYMMDD>/` 下建立/更新 `TODO.md` 与对应 `TODO-00X.md`？
- [ ] 接口/权限码变动是否**已经先**更新 `docs/04-api-contract.md`？`go test ./...` 的契约自检是否通过？
- [ ] 新增依赖是否只写进模块的 `RegisterDI`（没有新建 `di/` 包、没有全局 `db`、没有 `init()` 装配）？
- [ ] handler 是否未 import `gorm.io/*`？service 是否未 import `gin`？repository 是否全部参数化查询？
- [ ] 新增实体是否同步了模块 `Models()` 与 `testutil.AllModels()`？种子是否幂等（按 `code`/`username` 判存在）？
- [ ] 触及门禁时：白名单/配额键/`quotaCounters` 是否同步？是否补了端到端用例？
- [ ] 密钥/口令出参是否恒为 `******`？日志是否无敏感信息？数据源密钥是否 64 位 hex？
- [ ] 前端是否只走 `@/api/http` 出口、只用语义 token、没有裸色值与 `text-gray-*`？
- [ ] 前端是否仍在 `web/src/App.tsx` 声明式装配（没有重建自建外壳/布局）？
- [ ] `gofmt -l .`、`go vet ./...`、`go test ./...`（除 §6 第 1 条外）全绿？`npm run typecheck && npm run test && npm run build` 全绿？
- [ ] 涉及外壳/标签/门禁的改动是否跑过 `npm run e2e`？
- [ ] 完成任务后是否已回填状态（`- [x]` 与 `☑`）？
