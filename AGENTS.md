# AGENTS.md · kama 智能体与开发者总纲

> 本文件是**整个仓库的入口规范**，面向 AI 智能体（Agent）与核心开发者。
> 任何在本仓库进行的开发、重构、修复或新建子系统，都必须先阅读本文件。
>
> 本文件管三件事：**① 创建项目要求 ② 项目内工作流规范 ③ 总体 UED 规范**。
> 各子系统自己的 `AGENTS.md` 在此之上补充领域细节；两者冲突时，**本文件为准**。
>
> 血缘：本仓库由 `aluka_cloud` monorepo 中的 `bi`（大屏平台）与 `ls`（授权签发台）
> 连同三份共享层整体迁出而成（2026-12-27）；`ls` 迁出时通用化为产品无关的**授权管理系统**。

---

## 0. 仓库全景

kama 是一个 **Go 单体仓库（monorepo）**，含两个同构的「后端 + 内嵌前端」业务系统，
外加一个共享 Go 包层与两个共享前端库。两个系统是一对配合的**验签端 / 签发端**。

| 目录 | 定位 | 后端端口 | 前端 dev | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `backend/` | ★ Go 共享包（module `kama/backend`） | — | — | `pkg/adminserver` 微内核、`pkg/license` 授权内核、`pkg/quota` 配额门禁、错误码/响应包/加解密等 |
| `frontend/chestnut` | ★ UI 组件库 | — | 5175（演示站） | React 19 + TS + Tailwind 3 + Vite 6，**运行时仅依赖 `countup.js`** |
| `frontend/admin-web` | ★ 管理端外壳（`@aluka/admin-web`） | — | — | `AdminApp` 声明式装配 + 内置系统页 + `vite-preset.js` 宿主预设 |
| `bi` | **BI 大屏系统**（验签端） | 8099 | 5181 | 大屏设计器 + 全屏投放；DOC-05 规范的落地标杆 |
| `license` | **授权管理系统**（签发端，通用型） | 7800（仅回环） | 5189 | 持 Ed25519 私钥，按**产品**签发 `KAMA-LICENSE-V2` 授权文件（V1 存量兼容验签） |
| `docs/` | ★ 仓库级规范与设计 | — | — | **UED 规范、授权体系设计、注册文件格式规范在此**（见 §5） |

> 两个系统端口互不冲突，可并行联调：先起 `license` 签发，再在 `bi` 平台设置页导入。

### 0.1 每个业务系统的标准骨架

两个业务系统遵循同一套同构结构（新增系统也照此落位，否则 `vite-preset.js` 的相对路径约定会失效）：

```
<system>/
├── AGENTS.md          # 子系统级规范（领域红线、核心地图、自检清单）
├── README.md
├── docs/              # 编号文档：需求 / 架构 / 契约 / 前端方案 …（见 §1.4）
├── scripts/           # build.ps1 / build.sh（一键打包）
├── server/            # Go 后端
│   ├── cmd/<name>/    # 入口：配置 → adminserver.New → 注册模块 → Run
│   └── internal/
│       ├── modules/   # ★ 唯一装配层：每个业务域一个 adminserver.Module
│       ├── config/    # 宿主配置段（<NAME>_* 环境变量覆盖）
│       ├── handler/   # 参数绑定 → service → 统一响应
│       ├── service/   # 业务规则与事务边界
│       ├── repository/# ★ 唯一允许触碰 GORM 的层
│       ├── model/entity/
│       ├── transport/http/  # 路由 + 领域中间件
│       └── static/    # 前端构建产物 embed（SPA 托管）
└── web/               # React 19 + TS + Vite + Tailwind
    └── src/
        ├── api/       # 唯一 HTTP 出口（框架 request/http）
        ├── pages/  components/  store/  types/  utils/
        └── styles/    # tokens.css（生成物）+ index.css
```

**布局约定是硬的**：`vite-preset.js` 把宿主定位写成 `<repo>/<system>/web/`，`go.mod` 用
`replace kama/backend => ../../backend`，`package.json` 用 `file:../../frontend/*`，
`contract_test.go` 以 `frontend/admin-web/src/api` 作为仓库根判据。宿主不在这个布局下必须自行改这些路径。

---

## 1. 创建项目要求

### 1.1 新建系统：复制同构骨架，不要手抄某个子系统

本仓库没有脚手架工具。新建业务系统时：

1. 以 `license`（最小宿主）为蓝本复制目录骨架，再逐项替换标识：
   目录名、`go.mod` module 名与全部 import、`cmd/<name>`、二进制名、环境变量前缀 `<NAME>_`、
   前端 `package.json` name、`localStorage` 键、`index.html <title>`、端口；
2. 系统性地做大小写敏感的全局替换，替换完用 `grep -rn` 复核旧标识零残留——
   漏掉任一处都会在运行期以「404 / 存储键冲突 / 环境变量不生效」暴露；
3. 后端一切装配只发生在 `internal/modules/`（实现 `adminserver.Module`），不要新建 `di/` 包。

### 1.2 新建工程必须满足的硬性要求

| # | 要求 | 判定方式 |
| :--- | :--- | :--- |
| 1 | 后端可编译、可启动、迁移种子幂等 | `cd server && gofmt -l . && go vet ./... && go test ./...` 全绿 |
| 2 | 前端可构建、类型零诊断 | `cd web && npm run build`（含 `tsc --noEmit`）通过 |
| 3 | 已接入统一响应包与共享错误码 | 所有 handler 走 `response.OK/Created/Fail/FailErr` |
| 4 | 已接入 RBAC：菜单/权限/内置角色种子 | 模块 `Seeds()` 有域目录 + 菜单 + action |
| 5 | 已接入审计：写操作落库 | `internal/service/audit.go` 有动作常量，前端 `AUDIT_LABEL` 有中文名 |
| 6 | 前端已接入主题体系 | `web/src/styles/tokens.css` 与 `index.css` 就位，`index.html` 有首帧预着色脚本 |
| 7 | 前端消费 `chestnut` 与 `@aluka/admin-web` | `package.json` 有两条 `file:../../frontend/*` |
| 8 | 有 `scripts/build.ps1` + `build.sh` | 产出「前端内嵌的单二进制」 |
| 9 | **已写 `AGENTS.md` 与 `docs/` 编号文档** | 见 §1.4 |
| 10 | `README.md` 说明端口、账号、启动方式 | 与代码实际一致 |

### 1.3 共享包优先：不要重复造轮子

`backend/` 是跨系统共享层，**module 路径为 `kama/backend`**，子包在 `backend/pkg/<name>`。

| 包 | 职责 |
| :--- | :--- |
| `adminserver` | 微内核 + 模块插件：配置 / 数据库 / DI / 中间件 / 内置域（auth·rbac·audit·setting·preference·setup）+ 可选内置域（`builtin/sso`、`builtin/license`） |
| `license` | 授权内核：载荷定义、结构校验、`ValidateAgainstRegistry`、Ed25519 编解码。**签发端与验签端共用，格式逐字节一致** |
| `quota` | 配额门禁：注册文件解析、创建侧 `Middleware` + 展示侧 `ClipPage` |
| `response` / `errcode` / `pagex` | 统一响应包 `{code, message, data, traceId}`、跨服务通用码、分页 |
| `hashx` / `tokenx` / `cryptox` | 口令散列、JWT 双令牌、AES-256-GCM 加解密 |
| `logx` / `idd` / `gormx` / `dbcfg` / `process` / `ccclient` / `oidc` | 日志、ID、GORM 辅助、数据库配置、进程管理、配置中心客户端、OIDC RP 内核 |

- 新系统需要的通用能力，**先查 `backend/pkg` 是否已有**；确实没有且具备跨系统价值时，
  补充进 `backend/pkg` 并加单测，而不是在子系统内私有一份。
- 子系统内**禁止** fork 共享包再改。授权载荷格式、Magic、白名单或签发闸门的任何改动都必须改
  `pkg/license` 与 `pkg/quota`，并同步跑 `license` 与 `bi` 两端的测试。
- **授权内核不内置任何产品的白名单**：配额键、功能键、版本预设全部由各产品的注册文件
  （`license-registry.json`）声明。给新产品加配额维度 = 改注册文件，不改内核。

### 1.4 文档编号约定

每个业务系统的 `docs/` 用数字前缀编号，语义固定（顺序可比对，不要求逐号齐全）：

| 编号 | 语义 | 适用于 |
| :--- | :--- | :--- |
| `01-requirements.md` | 需求分析与验收标准 | bi |
| `02-architecture.md` / `02-backend-plan.md` | 架构与核心机制 | 按系统习惯 |
| `02-api-contract.md` / `04-api-contract.md` | ★ **接口契约（唯一事实源）** | 全部系统，必须有 |
| `03-frontend-plan.md` | 前端方案 | 全部前端系统 |
| `06-widget-property-spec.md` | 物料属性规格 | bi |

**仓库级规范（跨系统）统一放根 `docs/`**，不放子系统内——见 §5。

### 1.5 接入授权体系的附加要求

`license` 是签发端，`bi` 是验签端，二者经共享内核 `pkg/license` 对齐。要让一个系统成为可被签发的**产品**：

1. 产品提供一份 `license-registry.json`（格式见 `docs/注册文件格式规范.md`），在授权管理系统的
   「产品管理」页导入即成为可签发产品——零代码；
2. 产品侧（验签端）若基于 `adminserver`，显式注册 `builtin/license` 模块即可获得验签、门禁与配额；
   `bi` 走的是领域自有实现（`internal/modules/platform.go`），不要误引；
3. 验签端公钥在运行时配置（`sys_setting["license.publicKey"]`，`bi` 在平台设置页维护），
   与签发端「密钥管理」页的公钥逐字节一致。

两条易踩的坑：

- `quotaResources` **只登记创建类（POST/PUT）接口**，且**复制/导入/从模板派生等旁路创建端点也必须登记**（漏登即绕过门禁）；
- `ClipPage` 对「无授权上下文」是**安全放行**（静默不裁剪、不报错）→ 接入必须靠**端到端用例**验收，不能只看代码。

---

## 2. 项目内工作流规范

### 2.1 架构红线（全仓库硬性约束，违反即返工）

1. **接口契约先行**
   任何新增/修改接口（路径、入参、出参、错误码）**必须先更新 `docs/<NN>-api-contract.md`，再改代码**。
   实现与契约不一致一律按 bug 处理。

2. **统一响应包**
   控制面接口返回恒为 `{code, message, data, traceId}`；handler **只**调用
   `response.OK / Created / Fail / FailErr`，禁止绕过直接写响应体。
   数据面/运行面例外（如免登录投放 `/api/publish/*`）：**成功按协议官方格式，失败才用统一响应包**。

3. **分层单向依赖**
   ```
   transport/http → handler → service → repository → model/entity
   ```
   - `handler` **严禁 import `gorm.io/*`**，严禁写 SQL；
   - `service` **严禁 import `gin`**，上下文只用标准 `context.Context`；
   - `repository` 是**唯一**允许触碰 GORM 的层，只通过 `ErrNotFound / ErrDuplicate` 与上层通信；
   - `internal/modules/` 是**全服务唯一装配点**，`do.Provide` 只允许出现在模块的 `RegisterDI`；
     业务包内**严禁**全局 `var db *gorm.DB` 或 `init()` 装配副作用。

4. **权限编码两处登记**
   只在后端模块 `Seeds()` 与前端 `web/src/types/permission.ts` 两处登记；
   业务代码**禁止裸字符串权限**，判断只走 `usePermission()` + `PERM` 常量，**禁止按角色名分支**；
   侧栏菜单由 `/api/auth/menus` 驱动，**前端禁止硬编码菜单**。

5. **写操作必落审计**
   任何创建/修改/删除/导出/导入/签发/撤销都必须落审计；动作常量集中在 `internal/service/audit.go`（`Act*`），
   前端审计页的中文名在 `frontend/admin-web/src/pages/shared.tsx` 的 `AUDIT_LABEL` 同步。

6. **密钥与口令安全**
   口令散列只走 `hashx.Hash / Match`（严禁明文落库或日志打印）；
   上游密钥/平台密钥经 AES-256-GCM 加密落库，**出参恒为 `******`**，更新传 `******` 表示不变；
   **Ed25519 签发私钥严禁入库、严禁打印、严禁写日志**（日志只允许输出指纹）；
   **任何日志严禁打印密钥、密文、DSN、完整鉴权头**。

7. **SQL 安全**
   repository 一律参数化查询；**禁止字符串拼接 SQL**（`fmt.Sprintf` 拼 SQL 属严重违规）。
   bi 的动态数据源另有 `driver.Guard` 词法网关（只读白名单 + `driver.BindParams`）。

8. **前端分层红线**
   HTTP 出口只有框架的 `request` / `http`（`@aluka/admin-web`）；`api/` **禁止 import `store/`、`router/`**；
   时间/金额格式化走 `utils/format.ts`；颜色/字号/间距**只用语义 token**。

9. **不新增未登记的第三方依赖**
   前端运行时依赖以 `react / react-dom / react-router-dom / zustand / axios / chestnut / @aluka/admin-web` 为基线
   （bi 另有 `echarts` 等）。新增运行时依赖必须先说明理由并登记。

### 2.2 需求规划先行 + 任务看板闭环

接收到**新功能 / 重构 / 组件扩展 / 重大 Bug 修复**时，严格按以下流程推进，**严禁直接改代码**：

```
① 需求深度分析与技术规划（梳理影响面 + 契约对齐）
      ↓
② 建立当天看板 <system>/.work/todo/<YYYYMMDD>/TODO.md
      ↓
③ 每个里程碑建 TODO-00X.md（元数据 + 范围裁定 + DoD + 原子待办）
      ↓
④ 按序编码，每完成一组即跑测试
      ↓
⑤ 状态双向回填（TODO-00X.md 勾 - [x]；TODO.md 回填 ☑ 日期 并刷新进度）
      ↓
⑥ DoD 全部达成才关闭里程碑
```

**看板目录**：`<system>/.work/todo/<当天日期8位>/`（已 `.gitignore`，本机工作产物）。
`TODO-00X.md` 必须含：阶段元数据、范围裁定、可客观判定的验收标准（DoD）、原子待办列表。
**未经验证的工作不得勾选**（"写完了"不等于"验过了"）。

### 2.3 完成定义（DoD）：必须全绿

```bash
# 后端（全部系统，必须全绿）
cd <system>/server && gofmt -l . && go vet ./... && go test ./...

# 共享层（改了 backend/ 时）
cd backend && gofmt -l . && go vet ./... && go test ./...

# 前端（全部系统，含类型检查）
cd <system>/web && npm run typecheck && npm run build

# 组件库 / 外壳（改动时）
cd frontend/chestnut && npm run typecheck && npm run test && npm run build
cd frontend/admin-web && npm run typecheck && npm run test && npm run build
cd license/web && npm run typecheck && npm run test && npm run build
node scripts/check-shared-sync.mjs   # tokens 四份一致 + peer 对齐（P2-5）

# 端到端回归（bi 有；自带临时库与自签授权，不碰本地库）
cd bi/web && npm run e2e
```

> 本仓库文本文件统一 **LF** 行尾；`gofmt -l` 若整文件报红，先查行尾再查格式。

### 2.5 数据与产物纪律（`.gitignore` 与产物归属）

- **构建产物不入库**：`bin/`、`node_modules/`、`*.exe`、`*.log`、`*.db`、`frontend/*/dist/`；
- 两个宿主的 `server/internal/static/dist/` **只跟踪 `.gitkeep`**：构建顺序恒为「前端 → 单二进制」，
  不存在「手动复制 web/dist」这一步；
- 初始化向导写出的 `server/configs/db.generated.yaml`（含口令，0600）**严禁入库**；
- **`frontend/chestnut/dist/` 与 `frontend/admin-web/dist/` 是忽略的构建产物**：拉到含库新导出的代码后，
  **必须先 `npm run build` 两个库**，否则宿主 `tsc --noEmit` 会报 `Module '"chestnut"' has no exported member '...'`；
- 两个库都是 `file:` 依赖（`.npmrc` 的 `install-links=true` 复制安装）：改了库跑
  `bash scripts/reinstall-frontend-libs.sh` 一键重建两库并重装宿主本地副本（勿手动）。

### 2.6 提交规范

```
<type>(<scope>): <中文单行摘要>

改动 / 为什么 / 验证 / 遗留（详细正文）
用半角逗号与括号，不用空格

任务看板: <system>/.work/todo/<date>/TODO-00X.md
```

- `type`：`feat` / `fix` / `refactor` / `docs` / `chore` 等；
- `scope`：`backend` / `chestnut` / `admin-web` / `bi/web` / `bi` / `license` 等受影响范围；
- **末行带任务看板路径**（把改动关联回 TODO 阶段文档）。
- 提交前跑 §2.3 的对应命令 + `go build ./...`。

### 2.7 新增业务模块的标准做法

手工实现时，九步顺序不可颠倒：

1. 实体 `model/entity/<name>.go` → 2. 迁移种子（模块 `Models()` + `Seeds()`）→
3. 仓储 `repository/<name>.go` → 4. 服务 `service/<name>.go` →
5. handler `handler/<name>.go` → 6. 模块 `RegisterDI` 装配 →
7. 模块 `RegisterRoutes`（含权限码）→ 8. 前端页面与类型 →
9. 测试与验收（含 `docs/<NN>-api-contract.md` 同步）

**契约先行**：第 9 步的文档同步必须**提前**到编码之前（§2.1 第 1 条）。

### 2.8 智能体自检清单（提交前逐条核对）

- [ ] 是否已在 `<system>/.work/todo/<YYYYMMDD>/` 建立/更新 `TODO.md` 与 `TODO-00X.md`？
- [ ] 接口变动是否**已经先**更新 `docs/<NN>-api-contract.md`？
- [ ] handler 是否未 import `gorm.io/*`？service 是否未 import `gin`？业务包是否有全局 `db`？
- [ ] repository 是否全部参数化查询？有无字符串拼接 SQL？
- [ ] 密钥/口令出参是否恒为 `******`？日志是否无敏感信息？
- [ ] 权限编码是否两处登记？菜单是否后端驱动（未硬编码）？写操作是否全部落审计？
- [ ] 前端是否只用语义 token（无裸色值）？HTTP 出口是否仍只有框架的 `request`/`http`？
- [ ] `gofmt -l .`、`go vet ./...`、`go test ./...` 是否全绿？
- [ ] `npm run typecheck` 是否零诊断、`npm run build` 是否通过？
- [ ] 是否新增了未登记的第三方依赖？
- [ ] 完成任务后是否已回填状态（`- [x]` 与 `☑`）？

---

## 3. 总体 UED 规范

### 3.1 唯一事实源

**`docs/05-ued-spec.md`（DOC-05《前端 UED 规范》）是全仓库视觉与交互的唯一依据，
约束力为强约束**，适用于全部 web 应用与 `frontend/chestnut` 组件库。

Token 产物同处 `docs/`（`docs/assets/tokens.css`），生成脚本属 `bi`（`bi/scripts/gen-tokens.mjs`）。
章节内大屏视觉 §12、设计器坐标等 BigBI 特有内容已标注适用范围，其余章节对所有系统生效。

本节只给**入口与红线**，完整细则以 DOC-05 为准，不要在本文件复述细节。

### 3.2 三条产品气质（评审时对表）

管理端是**给专业用户每天用 8 小时的生产工具**，不是宣传页。

1. **克制**：像一台测量仪器——边框、留白、字重承担层级，颜色只在有意义时出现。
2. **密集**：一屏能读到 15 行表格数据，而不是 3 张卡片。信息密度就是专业感。
3. **可信**：状态色只在真实状态上使用（绿=正常，非"装饰性绿"），数字对齐、单位明确、时间精确。

### 3.3 六条可判定设计原则

| 原则 | 判定标准 |
| :--- | :--- |
| P1 层级来自对比，不来自装饰 | 遮住颜色只看灰度，仍能分辨标题/正文/辅助文字与容器边界 |
| P2 一屏一主角 | 每页有且仅有一个视觉焦点（通常表格或画布），其余控件降为中性色 |
| P3 密度优先 | 1366×768 下首屏可见数据行 ≥ 10 行；正文 ≥ 4 个字段 |
| P4 状态可见 | 异步操作 100ms 内给出反馈（骨架 / 按钮 loading / toast） |
| P5 一致性大于个性 | 同类控件全站同尺寸同间距；**新控件必须先入 chestnut 再使用** |
| P6 破坏性操作可撤销或需确认 | 删除一律二次确认并显示对象名；能软删的绝不硬删 |

### 3.4 "去 AI 味"红线（最高频返工点）

DOC-05 §2 列了 16 条症状与替代做法，以下几条**必须背下来**：

| # | 禁止 | 替代 |
| :--- | :--- | :--- |
| 1 | 渐变背景 / `linear-gradient` 大面积铺底 / 渐变文字 | 背景用 `--bg-surface`，标题用 `--text-primary` + 字重 |
| 2 | 玻璃拟态 `backdrop-blur` 到处用 | 实色 + 1px 边框 + 至多 3 级阴影；仅遮罩与悬浮工具条可用 `--bg-mask` |
| 3 | 全局 `rounded-2xl`（16px+）大圆角 | 圆角上限 **8px**（弹层 12px）；同界面只用 2 个圆角档 |
| 4 | 每张卡片都带 `shadow-lg` 与 hover 上浮 | 卡片默认**无阴影**，仅 1px 边框；hover 只改背景色，禁止 `translate/scale` |
| 5 | 四张等宽统计卡 + 大号图标 + 渐变数字 | 紧凑指标行（label 12px + 数值 20px `tabular-nums`）或表格 |
| 6 | **emoji 充当图标** | 统一线性 SVG 图标（`Icon` 组件，`stroke-width 1.5`） |
| 7 | 按钮/标签写英文占位（`Submit` `Dashboard`） | 全中文；技术名词保留英文（SQL、JWT、ID、URL） |
| 8 | 标题下必配宣传式副标题 | 页面标题**不配**副标题；说明用 `Tooltip` 或写进文档 |
| 9 | 居中对齐一切 | 正文与表单**左对齐**；仅空状态、错误页、成功结果居中 |
| 10 | 深色 = 纯黑 `#000` + 霓虹文字 | 深色底为深灰蓝 `--d-1 #10151B` 系；禁止 `#000`/`#fff` 直用 |
| 11 | 一屏 6 种以上强调色、彩虹标签 | 同屏彩色 ≤ 3 种；标签默认灰底，状态才用语义色 |
| 12 | 过度动效：入场逐个 fade-up、`scale(1.05)`、弹跳 | 动效 ≤ 240ms，仅 opacity / 位置(<8px)；**禁止 scale 与旋转入场** |
| 13 | 无边框"空气感"排版 + 巨大留白 | 数据区必须可扫读：表格有线、卡片有边、分组有标题栏 |
| 14 | 输入框只有 placeholder 没有 label | 每个控件必须有可见 `label`（用 `Field` 组件） |
| 15 | 假数据完美等宽、空值显示 0 | 空值统一 `—`（em dash）；格式化统一走 `utils/format.ts` |
| 16 | 巨型 Hero / 引导轮播 / 一次性蒙层 | 登录后直达内容；首次提示改行内提示条，可关闭并记忆 |

### 3.5 Token 与主题体系（不许绕开）

**三层结构**：原始色板 `--blue-500` → 语义 token `--bg-surface` → 组件 token。
**业务代码只允许使用第 2 层语义 token**（Tailwind 已映射为 `bg-surface` / `text-ink-2` / `border-line` 等）。

**九个主题 = 3 品牌 × 3 模式**，通过 `<html>` 属性切换：

```html
<html data-brand="blue" data-mode="dark" data-palette="default"
      data-radius="large" data-font="sans" data-header-layout="segmented"
      style="--h-header: 56px; color-scheme: dark">
```

- **brand**：`blue`（静水蓝，默认）/ `orange`（琥珀橙）/ `pink`（蔷薇粉）——品牌与模式**正交**；
- **mode**：`light` / `dark` / `eye`（护眼暖米黄）。**护眼是浅色系的第三档模式，与明暗互斥，不是叠加开关**；
- **外观扩展**：`data-palette` / `data-radius` / `data-font` / `data-header-layout`；`--h-header` 为 `44–80px`；
- `color-scheme` **只接受 `light`/`dark`**——写 `eye` 是非法值会被浏览器静默忽略，必须显式映射。

**Token 唯一来源是 `bi/scripts/gen-tokens.mjs`**：色值改动**只能改脚本再重跑**，禁止手改 CSS 产物。

```bash
cd bi && node scripts/gen-tokens.mjs
# tokens -> docs/assets + bi/web + license/web + frontend/chestnut 四份逐字一致（生成器一次写齐）
```

脚本内置 **114 项对比度断言**，**色值改动必须先过生成门禁，再谈视觉**。

### 3.6 跨宿主同步契约（最容易漏的一环）

**各 web 应用都不 import `chestnut/styles.css`**：它们各自有手写的 `src/styles/index.css` + 生成的
`tokens.css`，靠 `tailwind.config.js` 的 `content: tailwindContent()`（来自 `frontend/admin-web/vite-preset.js`）
直接扫 chestnut / admin-web 源码出工具类。

> **后果**：只改 `chestnut/src/styles/`，宿主的 **CSS 收不到**（JS 会更新），表现为「类挂上了、动画没有」，**且不报错**。

因此以下三类改动必须同步到**全部宿主 + 两个库**：

| 文件 | 来源 | 同步范围 |
| :--- | :--- | :--- |
| `web/src/styles/tokens.css` | `bi/scripts/gen-tokens.mjs` 生成 | 逐字一致 |
| `appearance.css`（外观变量层） | `frontend/chestnut/src/styles/appearance.css` | 宿主 `index.css` 以 `@import` 引入 |
| `.theme-transition` / `.scrollbar-none` 等全局规则 | 手写在各宿主 `index.css` | 宿主 + chestnut `base.css` |

> **`.scrollbar-none` 是必查项**：`TabBar` / `PageTabs` 的横向溢出靠隐藏滚动条，组件内联的
> `scrollbar-width: none` 只覆盖 Firefox，WebKit 需要宿主这条规则。漏了不报错，但标签条会被撑高。

**各宿主 `web/index.html` 的首帧预着色脚本是 `effectiveMode()` 的「第二实现」**，
必须与 `frontend/chestnut/src/theme.ts` 逐条对齐，并覆盖 `data-palette` / `data-radius` / `data-font` /
`data-header-layout` 与 `--h-header`——漏了首屏跳色。

一致性自检：

```bash
for f in */web/src/styles/tokens.css; do sed 's/\r$//' "$f" | md5sum; done | awk '{print $1}' | sort -u | wc -l   # 期望 1
grep -L "appearance.css" */web/src/styles/index.css                        # 期望无输出
grep -L "data-palette\|dataset.palette" */web/index.html                   # 期望无输出
```

### 3.7 组件库 `chestnut` 是唯一 UI 来源

- **不要自己写基础控件**：按钮、输入、表格、弹窗、抽屉、树、分页、标签栏、侧栏等**一律用 `chestnut` 导出**；
- **新控件必须先入 `chestnut`**（含 `src/index.ts` 导出、双语文案、单测、README 与 playground 演示）再在业务页使用；
- **明确不用**：Tailwind 默认色板别名（`text-gray-500`、`bg-slate-200`）、`rounded-2xl`、`shadow-xl`、
  `bg-gradient-to-*`、`hover:scale-*`、裸色值 `bg-[#1a6be0]`——**一律按 bug 处理**；
- **分栏（主从）布局必须走 `SplitPage` / `SplitPane` / `SplitToolbar` / `SplitBody` 元语**，
  宽度只能取 `wide` / `medium` / `narrow` / `compact` 四档（DOC-05 §6.4）；
- **表格操作列必须走 `RowActions` 收敛**：动作渲染为**文字链**，整列条目 ≤ 3 且「更多 ▼」占一格，
  危险项恒排最后（DOC-05 §9.4）。

### 3.8 关键尺寸速查（详见 DOC-05 §6 / §7）

| 区域 | 尺寸 |
| :--- | :--- |
| 顶栏 | 高 `44–80px` 可设，默认 `56px`；`AppHeader` 支持分段式/贯穿式 |
| 侧边栏 | 展开 `212px` / 折叠 `56px`（`w-14`） |
| 内容区 | 最大宽 `1440px`，左右内边距 `24px`，上下 `20px`（**不铺满**） |
| 页面标题 | 高 `40px`，18px/600，与下方间距 `16px` |
| 卡片 | 内边距 `16px`，圆角 `8px`，1px 边框，**无阴影**；标题栏高 `44px` |
| 表格 | 行高 `40px`，表头 `36px`（`--bg-sunken`），单元格左右 `12px` |
| 表单 | 控件高 `32px`，label 在控件上方（12px/600），项间距 `16px` |
| 弹窗 | 小 `420px` / 中 `560px` / 大 `720px`，内边距 `20px` |
| 抽屉 | 右滑，`480px` / `640px` |
| 间距 | 4px 基数，**只用** `4/8/12/16/20/24/32/40/48` |
| 字号 | 正文 `14px`；阶梯只有 `10/11/12/13/14/16/18/20/24/30` |
| 字重 | 只用 `400 / 500 / 600`，**禁止 700+** |
| 圆角 | `--r-sm 4px`（控件）/ `--r-lg 8px`（卡片、弹层） |

### 3.9 文案规范（"去 AI 味"最大的杠杆）

| 规则 | ✅ 正确 | ❌ AI 味 |
| :--- | :--- | :--- |
| 动词短语，直陈结果 | `保存成功` / `大屏已发布` / `授权已签发` | `哦，保存成功啦~` |
| 错误说"发生了什么 + 下一步" | `连接失败：账号或口令不正确。请核对后重试。` | `操作失败，请稍后重试。` |
| 不空泛承诺 | `支持 MySQL / PostgreSQL / SQL Server / SQLite` | `强大的多数据源接入能力` |
| 术语全站统一 | `数据源`、`数据集`、`组件`、`投放`、`画布`、`产品`、`客户`、`授权` | 同屏出现"报表/看板/图表"混用、"系统/产品"混用 |
| 数字与单位 | `1,204 万元` `3.2%` `18s` | `1204w`、`百分之3.2` |
| 英文保留原词 | `SQL`、`JWT`、`ID`、`URL` | `sql语句` |
| 空状态给动作 | `还没有产品 · 导入注册文件` | `暂无数据` |
| 不写解释性副标题 | 标题 `产品管理` | `产品管理 / 在这里高效管理你的所有产品` |
| 按钮词表固定 | `新建` `保存` `确定` `取消` `删除` `测试连接` `发布` `预览` `签发` `撤销` | `OK` `提交` `确认执行` `立即体验` |

### 3.10 提测前的视觉自检

```bash
cd <system>/web
# 以下命中数必须为 0（例外需在 PR 说明）
grep -rn "bg-\[\#\|text-\[\#\|border-\[\#" src --include=*.tsx --include=*.ts
grep -rn "rounded-2xl\|rounded-3xl\|shadow-xl\|bg-gradient-to\|backdrop-blur\|hover:scale-" src --include=*.tsx
grep -rnP "[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}]" src --include=*.tsx   # emoji
grep -rn "text-gray-\|bg-gray-\|border-slate-\|bg-blue-500\|text-slate-" src --include=*.tsx
grep -rn "text-white\|bg-white" src/components src/layouts src/pages --include=*.tsx
```

人工核对：截图对照 DOC-05 §2 的 16 条症状逐条打勾，命中即返工；
并在 **1366×768 与 1920×1080** 各截一张首页与一个列表页，检查 §3 P3 的密度标准。

---

## 4. 快速索引

| 我在找… | 去看 |
| :--- | :--- |
| 视觉/交互细则、组件规格、主题实现 | [docs/05-ued-spec.md](docs/05-ued-spec.md) |
| 授权体系架构、产品注册、签发/验签 | [docs/授权系统架构设计文档.md](docs/授权系统架构设计文档.md) |
| `license-registry.json` 怎么写 | [docs/注册文件格式规范.md](docs/注册文件格式规范.md) |
| 怎么让一个系统成为可签发产品 | [docs/新增系统接入指南.md](docs/新增系统接入指南.md) |
| 共享 Go 包有哪些 | [backend/pkg](backend/pkg) |
| 组件库有哪些组件、约定 | [frontend/chestnut/README.md](frontend/chestnut/README.md) |
| 管理端外壳怎么接 | [frontend/admin-web/README.md](frontend/admin-web/README.md) |
| BI 的领域红线与设计器机制 | [bi/AGENTS.md](bi/AGENTS.md) |
| 授权管理系统的领域红线与签发闸门 | [license/AGENTS.md](license/AGENTS.md) |
| 某个系统的接口契约 | `<system>/docs/<NN>-api-contract.md` |
| 今天的任务看板 | `<system>/.work/todo/<YYYYMMDD>/TODO.md` |
