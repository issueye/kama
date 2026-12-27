# BI 大屏系统 · 拖拽式数据可视化大屏

<p align="center">
  <strong>现代化、高性能、轻量级开箱即用的自助式 BI 大屏设计与数据分析系统</strong>
</p>

<p align="center">
  <b>拖拽设计</b> · <b>动态多数据源</b> · <b>SQL 安全建模</b> · <b>RBAC 权限管控</b> · <b>自适应多端投放</b> · <b>单二进制极简部署</b>
</p>

---

## 📖 项目简介

**BI 大屏系统** 是专为企业与个人开发者打造的现代化商业智能（BI）数据大屏可视化平台：低代码拖拽画布、
动态多源数据库接入、SQL 词法级安全网关、细粒度角色权限体系与多模式自适应投屏引擎。

自 2026-09-24 起，BI 大屏系统的后端与前端**整体运行在 kama 共享框架之上**：
后端是「`backend/pkg/adminserver` 微内核 + BI 业务模块插件」，前端是「`@aluka/admin-web` 的 `<AdminApp />` 声明式外壳 + BI 业务页面」。
进程管理、配置加载、数据库、DI、HTTP 引擎、鉴权/RBAC/审计/设置/偏好/工作台等**通用域由框架提供**，
BI 只保留自己的业务域（大屏、数据源、数据集、模板、组合、素材、公告、部门、字典、授权与配额）。
架构细节与红线见 [AGENTS.md](AGENTS.md) 与 [docs/02-backend-plan.md](docs/02-backend-plan.md) / [docs/03-frontend-plan.md](docs/03-frontend-plan.md)。

### 🌟 核心特性

- 🎨 **专业级可视化大屏设计器**：自由画布、标尺网格、多比例缩放（25%~200%）、
  6 轴吸附与对齐参考线、框选/多选、6 种对齐与水平/垂直均分、50 步撤销重做、完整快捷键体系。
- 📊 **插件化组件物料库**：`WidgetDef` 规格驱动的注册表，内置折线/柱状/饼图/仪表盘/雷达/散点/漏斗/
  热力/旭日/矩形树/组合图、指标卡、数据表格、富文本、时钟、视频、iframe、天地图、装饰与边框容器等物料。
- 🔌 **动态多业务数据源连接池**：支持 **MySQL**、**PostgreSQL**、**SQL Server**、**SQLite**、**HTTP**（REST/JSON）
  与内置 **JavaScript 脚本引擎**；运行时懒建连接池、配置指纹变更自动重建、Janitor 空闲回收、零行 `1=0` 列元数据安全探测。
- 🛡️ **词法级 SQL 安全网关（SQL Guard）**：词法状态机去注释与字面量掩码，
  只读白名单（仅 `SELECT` / `WITH`），拦分号多语句与危险关键字，`:name` 强制走驱动占位符绑定。
- 🔒 **企业级 RBAC 权限管控**（框架内置域）：用户-角色-权限三级模型，JWT 双令牌（Access + Refresh），
  权限码由种子统一维护、前后端两处登记并由 `go test` 契约自检兜底；bcrypt 口令散列，数据源口令 AES-256-GCM 加密、出参恒定掩码。
- 💳 **产品授权与配额门禁**：Ed25519 授权文件验签 + 指纹绑定；无有效授权时全站 `/api` 拦截（登录/向导/授权/投放等白名单除外），
  配额覆盖大屏/模板/组合/数据源/数据集/成员/公告七类资源，列表按授权上限裁剪并在页面提示。
- 📺 **自适应大屏投屏**：4 种自适应模式（`scale` / `stretch` / `width` / `height`）、组件级轮询取数、
  免登录投放通道（投放令牌自证，观众无需账号，与用户登录态分离）。
- 🧩 **通用管理外壳**（框架内置域）：登录、两步初始化向导、侧栏 + 多标签页、主题外观（品牌 × 明暗/护眼 × 色彩预设/圆角/字体）、
  个人中心、用户/角色/权限/审计/系统设置页面；BI 覆盖用户、角色、权限三页以保留部门树与权限 CRUD。
- 🚀 **单二进制独立分发**：前端产物经 Go `embed.FS` 内嵌，一键编译产出单可执行文件。

---

## 🛠️ 技术栈全景

| 领域 | 核心技术选型 | 说明 |
| :--- | :--- | :--- |
| **后端语言与框架** | **Go 1.25** · **Gin** · **GORM** | REST API 服务 |
| **应用框架（共享）** | `backend/pkg/adminserver` | 微内核：配置/数据库/DI/引擎/中间件 + 内置 setup/auth/rbac/setting/audit/preference 域与模块契约 |
| **依赖注入** | **samber/do** | 业务域只在自己的模块 `RegisterDI` 中登记依赖 |
| **元数据库支持** | **SQLite** / **MySQL** / **PostgreSQL** / **SQL Server** | 默认纯 Go SQLite（无 CGO） |
| **业务动态数据源** | **MySQL** / **PostgreSQL** / **SQL Server** / **SQLite** / **HTTP** / **脚本引擎** | 运行时连接池 + 元数据探测 |
| **安全与加解密** | `golang-jwt/jwt/v5` · `crypto/aes` · `bcrypt` · **Ed25519** | 双 Token、AES-256-GCM、口令散列、授权验签 |
| **前端语言与框架** | **React 19** · **TypeScript 5.9** · **Vite 6** | — |
| **前端框架（共享）** | `@aluka/admin-web` | 声明式 `<AdminApp />` 外壳：认证 store、菜单、标签页、外观、系统页 |
| **组件库（共享）** | `frontend/chestnut` | 唯一 UI 来源（本地 `file:` 依赖） |
| **前端状态管理** | **Zustand 5** | 设计器状态、授权状态、外观偏好、脏页标记 |
| **样式与主题** | **TailwindCSS 3** + 语义 token | 管理端主题体系；大屏为独立深色视觉 |
| **图表可视化** | **Apache ECharts 5** | 大屏图表渲染与自适应 ResizeObserver |
| **国际化** | **i18next / react-i18next** | BI 业务页面中英双语；框架外壳为中文 |

---

## 📐 系统架构设计

```
BI 大屏系统整体架构（迁移后）
├── 共享后端框架 backend/pkg/adminserver（微内核）
│   ├─ 生命周期/配置/数据库/DI/引擎与中间件（recover、request-id、access-log、cors、auth、perm）
│   ├─ 内置域：setup（两步向导）、auth（双令牌）、rbac（用户/角色/权限/审计/设置/偏好 + /dashboard + 60s 权限缓存）、
│   │            setting（/settings*、/features）、audit、preference（/preferences）
│   └─ 可选内置域：sso（Base OIDC，BI 显式注册、默认关闭）
│
├── BI 后端 server/internal（模块插件）
│   ├─ modules/     模块装配层（唯一装配点）：platform/basic/data/screen/template/asset/announcement
│   ├─ handler/ service/ repository/ model/   业务域分层（handler→service→repository→entity 单向依赖）
│   ├─ driver/     动态数据源连接池 + SQL 安全网关（词法清洗 / :name 参数绑定）
│   ├─ migrator/   BI 幂等种子（权限码与演示账号、字典部门、演示数据源与数据集、演示大屏、内置模板）
│   └─ static/     前端产物 embed + 内嵌 license-registry.json
│
└── 共享前端框架 @aluka/admin-web + chestnut（管理端外壳与组件库）
    └── BI 前端 web/src
        ├─ App.tsx      声明式装配：routes / standaloneRoutes / shellGuard / systemPages / topbarExtra
        ├─ editor/      设计器内核（Canvas、geometry、history、useDragResize、keys、groups）
        ├─ widgets/     物料注册表、渲染管道（WidgetRenderer/EChart）、数据适配器（toChartData）
        ├─ pages/       工作台、大屏列表/设计器/投放、数据源、数据集、模板、组合、资源、公告、用户/角色/权限/部门/字典/平台设置
        └─ api/ store/ hooks/ types/   业务接口、状态与类型（http.ts 为唯一 axios 出口）
```

请求链路（简化）：

```
Request → Recover → RequestID → AccessLog → CORS
        → /api 全局门禁（授权门禁 License → 配额门禁 quota，白名单见 AGENTS.md §1.5）
        → Auth（框架双令牌） → Perm(权限码) → Handler → Service → Repository → DB
        → { code, message, data, traceId }
```

---

## 🚀 快速开始

### 方式一：开发模式（后端 8099 + 前端 dev 5181）

```bash
# 1) 启动后端（工作目录须为 server/；默认读取 configs/config.yaml）
cd server
go mod download
# 仓库配置为安全默认（回环监听 + release + 无内置密钥），启动前必须注入两个密钥：
export BI_AUTH_JWT_SECRET="$(openssl rand -hex 32)"
export BI_SECURITY_DATASOURCE_KEY="$(openssl rand -hex 32)"
go run ./cmd/server -config configs/config.yaml     # 监听 127.0.0.1:8099（server.host / server.port 可改）
curl http://127.0.0.1:8099/healthz                  # {"status":"ok",...}

# 2) 启动前端 dev server（另开一个终端）
cd web
npm install                                          # 首次；会安装 chestnut 与 @aluka/admin-web 的本地副本
npm run dev                                          # http://127.0.0.1:5181，/api 代理到 127.0.0.1:8099
```

首次启动（`database.driver=sqlite`、`autoMigrate/seed` 为 true）自动完成：
元数据库建表（框架 `sys_*` 8 张、SSO 模块 3 张、BI 业务 11 张）→ 幂等种子（内置角色与框架菜单、BI 权限码与菜单、
演示账号、字典与部门、演示数据源与数据集、演示大屏 `demo-overview`、3 个内置设计模板）→ 演示业务库 `server/data/demo.db`。

> 空库引导模式：若 `database.driver` 留空，框架以内存 SQLite 启动，浏览器打开站点会进入**两步初始化向导**（`/setup`），
> 由向导写入数据库配置（`configs/db.generated.yaml`，含口令、权限 0600、**严禁入库**）后再进入正常模式。

浏览器打开 `http://127.0.0.1:5181` 即可使用。`npm run preview` 使用 `:4181`，同样代理 `/api`；
CORS 精确白名单为这两个 Origin（`cors.allowAll=false`）。

### 方式二：生产构建（单二进制，推荐）

```bash
# Windows (PowerShell)
pwsh -File ./scripts/build.ps1

# Linux / macOS / Git Bash
bash ./scripts/build.sh
```

脚本先构建前端（vite 直接清空并重写 `server/internal/static/dist`）再编译 Go，产物为根目录 `bin/bi.exe`（或 `bin/bi`）。
运行后访问 `http://127.0.0.1:8099`（前端与 API 同源，由框架内嵌 dist 托管，无需额外 Web 服务器）：

```bash
./bin/bi.exe            # 工作目录建议为 server/（默认读取 configs/config.yaml）
```

---

## 🔑 默认账号

演示账号**默认不播种**（`database.seedDemoUsers=false`），首个管理员走初始化向导创建；本地联调显式开启 `seedDemoUsers: true`（或 `BI_DATABASE_SEED_DEMO_USERS=true`）后写入 3 个演示账号，登录后请立即改密。存量库已播种的账号不会被自动删除，仍为默认口令时启动日志会告警：

| 账号 | 初始口令 | 框架内置角色 | 权限范围 |
| :--- | :--- | :--- | :--- |
| `admin` | `Admin@123` | 超级管理员 `admin` | 全部权限（含系统管理、授权与平台设置） |
| `dev` | `Dev@123` | 运营人员 `operator` | BI 业务域权限（数据源/数据集/大屏/模板/组合/资源/公告）+ 部门与字典只读 |
| `viewer` | `Viewer@123` | 观察者 `viewer` | 已发布大屏的查看/投放，以及模板、组合、资源的只读 |

> 角色与角色-权限关系由框架种子建立，BI 种子只**追加** BI 域权限码（不改动框架域）。
> 权限码两处登记：后端种子（框架 `backend/pkg/adminserver/builtin/rbac/seeds.go` + BI `server/internal/migrator/seed_biz_rbac.go`）
> 与前端 `web/src/types/permission.ts`（框架域另见 `frontend/admin-web/src/types/permission.ts`），
> 两侧不一致会被 `go test ./...` 的契约自检拦下。

---

## ✅ 测试与验收

```bash
# 后端：格式 / 静态检查 / 全量测试（含前端↔后端契约自检、模块实体清单一致性）
cd server && gofmt -l . && go vet ./... && go test ./...

# 前端：类型检查 / 单测 / 构建（产物直接写入 server/internal/static/dist）
cd web && npm run typecheck && npm run test && npm run build

# 端到端回归（真机 headless Chrome，18 项断言：标签栏、筛选 query 往返、窄屏、授权门禁与白名单）
cd web && npm run build && npm run e2e
```

- 后端测试设施分两套：`internal/testutil`（临时 SQLite + `AllModels()` + `FixUser`，供 repository/service 用例）
  与 `internal/apptest`（完整应用 + httptest + `Login/AdminToken/Do/IssueLicense`，供路由/门禁/端到端用例）。
- e2e 环境变量：`BI_E2E_PORT`（默认 18080，`+1` 端口给 CDP）、`BI_E2E_CHROME`（浏览器可执行文件）、
  `BI_E2E_KEEP=1`（保留临时目录）；脚本自建临时库与自签授权，**不碰开发者本地 `server/data/bi.db`**。
- **当前有一条已知红灯**：`internal/transport/http/router_test.go` 的 405 用例仍断言 `A0400`，框架已统一回 `A0405`；
  其余用例全绿。完整清单见 [AGENTS.md](AGENTS.md) §6。

---

## ⚙️ 配置与环境变量

配置为**一份 `server/configs/config.yaml`**，由框架与宿主共同解析：框架六段
（`server` / `database` / `auth` / `cors` / `log` / `static`）+ BI 宿主六段（`security` / `query` / `map` / `license` / `resource` / `sso`）。
环境变量前缀 **`BI_`**，命名规则 `BI_ + 路径大写下划线`（如 `server.port` → `BI_SERVER_PORT`）。

| 环境变量 | 默认 | 说明 |
| :--- | :--- | :--- |
| `BI_SERVER_PORT` | `8099` | 监听端口（必须 1–65535） |
| `BI_DATABASE_DRIVER` / `BI_DATABASE_DSN` | `sqlite` / `data/bi.db` | 元数据库；`driver` 留空即进入空库引导模式 |
| **`BI_AUTH_JWT_SECRET`** | 无（必填） | JWT 签名密钥；仓库配置不内置，release 下已知默认值拒绝启动 |
| **`BI_SECURITY_DATASOURCE_KEY`** | 无（必填） | 数据源口令加密密钥，**必须 64 位 hex（32 字节）**；存量部署先注入原值保活，轮换另行迁移 |
| `BI_QUERY_MAXROWS` / `BI_QUERY_HARDMAXROWS` / `BI_QUERY_TIMEOUTSEC` | 1000 / 10000 / 10 | 取数行数上限与超时 |
| `BI_TIANDITU_TOKEN` | 演示 Token | 天地图令牌（也可在平台设置页配置，库内值优先） |
| `BI_RESOURCE_DIR` / `BI_RESOURCE_MAX_IMAGE_MB` / `BI_RESOURCE_MAX_MEDIA_MB` | `data/uploads/asset` / 10 / 200 | 素材落盘目录与单文件上限 |
| `BI_SSO_*` | 见下节 | Base OIDC 相关开关 |

生产环境务必覆盖 `BI_AUTH_JWT_SECRET` 与 `BI_SECURITY_DATASOURCE_KEY`；`server/database` 其余项按需调整。
非引导模式下，宿主配置段会在装配期 `Validate()`：密钥长度、取数上限/超时、资源目录与大小上限不合法即**启动失败**并给出修复提示。

### 元数据库切换

```bash
# MySQL
BI_DATABASE_DRIVER=mysql BI_DATABASE_DSN='root:password@tcp(127.0.0.1:3306)/bi?charset=utf8mb4&parseTime=True&loc=Local' ./bin/bi.exe

# PostgreSQL
BI_DATABASE_DRIVER=postgres BI_DATABASE_DSN='host=127.0.0.1 user=postgres password=password dbname=bi port=5432 sslmode=disable' ./bin/bi.exe

# SQL Server
BI_DATABASE_DRIVER=sqlserver BI_DATABASE_DSN='sqlserver://sa:password@127.0.0.1:1433?database=bi&encrypt=disable' ./bin/bi.exe
```

> 生产建议元数据库使用 MySQL/PostgreSQL（SQLite 单文件库的写并发受限）。

### Base OIDC（可选，默认关闭）

BI 使用共享 `backend/pkg/adminserver/builtin/sso` Module 作为 OIDC Client，由 `main.go` 显式注册；
启用后由 Base 负责登录，BI 只接收后端签发的一次性 ticket，并兑换 BI 本地 access/refresh，
再复用 `/api/auth/me`、`/api/auth/menus` 与现有权限/配额门禁。默认配置：

```yaml
sso:
  enabled: false
  providerID: base
  issuer: http://127.0.0.1:7802
  clientID: bi
  redirectURI: http://127.0.0.1:5181/api/auth/sso/base/callback
  allowedOrigins:
    - http://127.0.0.1:5181
    - http://127.0.0.1:4181
  autoProvision: false
```

可用 `BI_SSO_ENABLED`、`BI_SSO_ISSUER`、`BI_SSO_CLIENT_ID`、`BI_SSO_CLIENT_SECRET`、`BI_SSO_REDIRECT_URI`、
`BI_SSO_ALLOWED_ORIGINS`、`BI_SSO_AUTO_PROVISION` 等 `BI_SSO_*` 覆盖；数组/逗号列表用逗号分隔。
Base 必须登记 client：`client_id=bi`、redirect URI `http://127.0.0.1:5181/api/auth/sso/base/callback` 与对应 Origin。
`AutoProvision` 默认关闭，外部 group 不会直接授予 BI 权限，默认角色不是 `admin`。

SSO 不改变 License/quota 边界：无 License 时仍可访问身份源、登录、SSO ticket 流程、授权导入/状态白名单；
业务接口继续受 License 与 quota 控制。机器投放仍使用独立的 `/api/publish/**` 投放令牌，不与用户 SSO ticket/access token 混用。

---

## 💳 授权（License）与配额

- 授权由 `platform` 模块经 `adminserver.APIGuard` 挂在框架 `/api` 全局链路上，**覆盖全部 `/api` 路由**（含框架内置路由），
  且早于鉴权中间件；白名单仅：`/api/auth/`、`/api/settings/public`、`/api/settings`、`/api/license`、
  `/api/publish/`、`/api/setup/`、`/api/features`、`/api/preferences`。
- 未激活时管理端会被 `RequireLicense` 拦到 **平台设置**（`/system/platform`，即授权导入入口）；
  资产页面的列表会按授权上限裁剪并在页面提示"已按授权上限显示前 N 条"。
- 配额键（`web/src/license-registry.json` 的 `quotaResources`，7 个）：
  `screen`（含导入/复制/从模板建屏）、`template`（含从大屏另存）、`composite`（含从组件另存）、
  `datasource`、`dataset`、`member`（创建用户）、`announcement`。
- 指纹绑定当前部署；更换机器/域名后需重新签发。`license.publicKey` 为空时只认库内 `license.publicKey`（可在平台设置页写入）。

---

## 📂 目录结构索引

```
bi/
├── AGENTS.md                    # ★ 架构红线、模块契约、门禁白名单、测试设施、已知缺口
├── docs/                        # 设计与契约文档
│   ├── 01-requirements.md       # 需求分析与验收标准
│   ├── 02-backend-plan.md       # 后端结构：微内核 + 模块插件 + 请求链路 + 测试策略
│   ├── 03-frontend-plan.md      # 前端结构：AdminApp 装配 + 设计器内核 + 工程配置
│   ├── 04-api-contract.md       # 接口契约（强约束基线，改接口先改这里）
│   └── （05-ued-spec.md 已上移为仓库通用规范：docs/05-ued-spec.md）
├── scripts/
│   ├── build.ps1 / build.sh     # 一键打包：前端 → 内嵌 dist → Go 单二进制
│   └── gen-tokens.mjs           # 语义 token 生成（色值改动唯一入口）
├── server/                      # Go 后端（module 名 bi）
│   ├── cmd/server/main.go       # 入口：声明宿主配置段 + 注册模块 + Run
│   ├── configs/config.yaml      # 配置模板（框架六段 + BI 宿主六段）
│   ├── internal/
│   │   ├── modules/             # ★ 模块装配层（唯一装配点）
│   │   ├── config/              # BI 宿主配置段与校验
│   │   ├── driver/              # 动态数据源连接池 + SQL 安全网关
│   │   ├── handler/ service/ repository/ model/   # 业务域分层
│   │   ├── migrator/            # BI 幂等种子
│   │   ├── transport/http/      # 路由注册与授权门禁中间件
│   │   ├── static/              # 前端 embed + license-registry.json
│   │   ├── testutil/ apptest/   # 两套测试设施
│   │   └── bizcode/ pkg/        # 领域错误码、文件存储、投放令牌
│   ├── scripts/smoke_test.sh    # 历史冒烟脚本（迁移前口径，未随框架切换复验）
│   └── data/                    # SQLite 元数据库 + 演示库（gitignore）
└── web/                         # React 前端
    ├── src/
    │   ├── App.tsx main.tsx     # 声明式装配与入口（Token/折叠态存储键）
    │   ├── api/                 # 业务接口（http.ts 是唯一 axios 出口）
    │   ├── components/auth/     # RequireLicense（授权门禁）
    │   ├── components/biz/      # UnsavedGuard / LanguageSwitch / QuotaHint 等
    │   ├── editor/              # 设计器内核（Canvas/几何吸附/历史栈/快捷键/分组）
    │   ├── widgets/             # 物料注册表、渲染管道、数据适配器
    │   ├── pages/               # 业务页面（bi/*、system/*、dashboard、auth、error）
    │   ├── store/ hooks/ types/ utils/ i18n/       # 状态、Hook、类型、工具、国际化
    │   └── styles/              # tokens.css（生成物）+ index.css
    ├── scripts/e2e-page-tabs.mjs # 真机 E2E（npm run e2e）
    └── vite.config.ts tailwind.config.js index.html
```

---

## 🔒 安全体系设计

1. **SQL 网关四重防护**：词法去注释 + 字面量掩码；仅 `SELECT` / `WITH`；拦分号多语句与高危关键字；
   命名参数 `:name` 全部转为驱动层占位符（`?` / `$1` / `@P1`），**无字符串拼接**；查询强制超时与最大行数。
2. **口令与密钥全链路脱敏**：数据源口令 AES-256-GCM 落库（`password_cipher`），出参恒 `******`，
   更新传 `******` 表示不变；日志严禁打印明文口令、密文与完整 DSN；JWT 密钥与数据源密钥由环境变量注入。
3. **权限与审计**：权限码两处登记 + `go test` 契约自检；框架域写操作落 `sys_audit` 并在审计页可查
   （BI 业务域接入情况见 [AGENTS.md](AGENTS.md) §6）。
4. **门禁与授权边界**：License 门禁先于鉴权、覆盖全部 `/api`；配额门禁按注册文件拦创建类请求；
   投放通道独立令牌、匿名可达但只开放 `/api/publish/**`。

---

## 🤝 参与开发

- 架构红线、模块契约、任务看板与自检清单：见 [AGENTS.md](AGENTS.md)（**改代码前必读**）。
- 新增业务模块/物料组件：`docs/03-frontend-plan.md` §8（新增一个图表组件）、`AGENTS.md` §4.6。
- 接口契约变更：先改 `docs/04-api-contract.md`，再改代码；提交信息遵循根 `AGENTS.md` §2.6 的格式并附任务看板路径。
- 视觉/交互：一律以 [docs/05-ued-spec.md](../docs/05-ued-spec.md)（DOC-05）为准。

---

## 📄 开源与许可证

本项目采用 [MIT License](LICENSE) 许可证。
