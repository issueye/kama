# 前后端接口对接文档（契约基线）

| 项目 | 内容 |
| --- | --- |
| 文档编号 | DOC-04 |
| 版本 | v1.1 |
| 日期 | 2026-09-24 |
| 约束力 | **强约束**。前后端一律以本文档为准；字段或路径变更必须先改本文档再改代码 |
| 关联 | [DOC-01 需求分析](./01-requirements.md) · [DOC-02 后端计划](./02-backend-plan.md) · [DOC-03 前端计划](./03-frontend-plan.md) |

> **v1.1 迁移说明（2026-09-24）**：BI 后端已迁移到共享框架 `backend/pkg/adminserver`（微内核 + `Module` 插件）。
> BI 自有的 config / DI / 路由装配 / 认证 / RBAC / 偏好 / 设置实现被删除，改由框架内置模块承担
> （`builtin/{auth,rbac,audit,setting,preference,setup,sso}`）；BI 业务域迁入 `bi/server/internal/modules/*`，
> **HTTP 路径与载荷形状保持不变**。本文档因此有如下变化：
>
> 1. 认证、用户/角色/权限、偏好、系统设置、审计、工作台、初始化向导、授权管理等接口改为**框架契约**，以框架实现为准；
> 2. 新增「授权门禁」语义（无授权时非白名单 `/api` 请求返回 `B0520`，白名单见 §3.22.3）；
> 3. §1.4 权限编码总表拆分为「框架域」与「BI 域」两段（框架已提供权限 CRUD、审计、工作台等新节点）；
> 4. 前端 `api/http.ts` 只做薄桥接，axios 单例 / 令牌注入 / 刷新队列 / 拦截器统一由 `@aluka/admin-web` 提供（见 §6）；
> 5. 本章所有路径已逐一与路由注册代码核对；`bi/server/internal/modules/contract_test.go` 的
>    `TestFrontendContractAlignment` 会在 `go test` 阶段硬断言「前端调用路径 → 后端路由」「前端权限码 → 后端权限目录」双向一致。

---

## 1. 通用约定

| 项 | 约定 |
| --- | --- |
| Base URL | 开发：`http://127.0.0.1:8099`，前端经 Vite 代理 `/api`；生产：同源部署 |
| 路径前缀 | 所有业务接口以 `/api` 开头；健康检查 `/healthz` 除外 |
| 传输格式 | 请求/响应均为 `application/json; charset=utf-8`，字段命名 **lowerCamelCase** |
| 认证 | `Authorization: Bearer <accessToken>`，除 `/api/auth/login`、`/api/auth/refresh`、`/api/auth/providers`、`/api/auth/sso/*`（logout 除外）、`/api/setup/*`、`/api/settings/public`、`/api/files/*`、`/api/publish/*`、`/api/map/tianditu/config`、`/api/map/geojson/{adcode}`、`/healthz` 外全部必需；**`/api/auth/*` 已由框架内置 `auth`/`sso` 模块提供（路径与形状与迁移前一致，见 §2）**；`/api/auth/sso/*` 只承载 OIDC 一次性 ticket 流程，ticket 不得当作业务 token；`/api/files/*` 为图片静态访问，供 `<img>` 直连（无法携带请求头），由 UUID 文件名 + 扩展名白名单兜底；`/api/publish/*`（§3.19）为**大屏投放免登录通道**，用大屏自身的「投放令牌」自证身份，命令式地不携带 JWT，故同样进入 License 门禁白名单（§3.22.3） |
| 时间 | 一律 RFC3339 字符串（UTC，带 `Z`），如 `2026-08-28T02:11:00Z`；前端按本地时区展示 |
| 主键 | `int64` 自增，JSON 中为 number；前端新建组件可用临时字符串 id，保存后由响应回填 |
| 软删除 | 通过 `deletedAt` 实现，接口不返回已删除数据 |
| 状态字段 | `status`：`1=启用`，`0=禁用` |
| 跨域 | 生产默认关闭；开发/预览只允许精确 Origin `http://127.0.0.1:5181`、`http://127.0.0.1:4181`，允许 `Authorization` 头与常用方法 |
| 请求追踪 | 响应头 `X-Request-Id`；前端 axios 自动透传，异常提示时展示 |

### 1.1 分页

请求（Query 参数）：`page`（默认 1，≥1）、`pageSize`（默认 20，最大 200）、`sort`（可选，形如 `createdAt:desc`）。

响应 `data`：

```json
{ "list": [], "total": 128, "page": 1, "pageSize": 20 }
```

> **授权配额约束（取数口径，不是错误）**：列表的 `list` 与 `total` 受授权配额上限约束——授权 N 个时最多返回 N 条，
> `total` 同步收敛为 N；页码落在授权窗口之外时 `list` 为空、`total` 仍报 N。
> 生效配额按签发语义合并（见 §3.22.1）：载荷 `quotas` 为覆盖值、缺失键跟随版本预设，
> 因此注册表内每个配额键恒有生效上限；仅 `-1`（无限）不裁剪，
> 无授权上下文的通道（如 §3.19 免登录投放）同样不裁剪。
> 超限**不返回 403**（列表始终 200）；创建超限才由 `B0540` 拦截。
>
> **`quotaLimit`（可选字段，2026-09-11 新增）**：仅当本次列表**确实被授权上限裁掉过内容**时才出现，
> 值＝本次生效的授权上限 N；前端据此提示「已按授权上限显示前 N 条」。
> 未被裁剪时（库内条数 ≤ 上限、`-1` 无限、未覆盖该键、无授权上下文）**该字段整体缺失**——
> 不能写成"有上限就提示"，否则库内 3 条、上限 5 个会提示出一个虚假的上限。

### 1.2 统一响应包

所有接口（含错误）HTTP 状态码与语义一致（200/201/400/401/403/404/405/409/500/504），响应体恒为：

```json
{
  "code": "00000",
  "message": "ok",
  "data": { },
  "traceId": "b1a9c2e4-..."
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| code | string | 5 位业务码，`"00000"` 表示成功 |
| message | string | 可直接展示给用户（中文，不含堆栈/SQL） |
| data | any\|null | 业务数据，失败时为 `null` |
| traceId | string | 与 `X-Request-Id` 一致，排障用 |

前端解包规则：`code !== "00000"` 视为业务失败；HTTP 401 触发刷新令牌，403 触发权限提示。

### 1.3 错误码字典

| HTTP | code | 含义 | 前端处理建议 |
| --- | --- | --- | --- |
| 200 | `00000` | 成功 | — |
| 400 | `A0100` | 请求参数错误（校验失败） | toast message；表单接口回填 `data.fieldErrors` |
| 400 | `A0211` | 令牌无效或已过期 | 跳转登录 |
| 400 | `A0212` | 访问令牌已过期 | 静默刷新令牌并重放请求 |
| 401 | `A0200` | 未登录或缺少令牌 | 清除登录态并跳登录页 |
| 401 | `A0210` | 账号或密码错误 | 登录页提示 |
| 401 | `A0213` | 账号已被禁用 | 登录页提示 |
| 403 | `A0300` | 访问未授权 | 跳 403 页 |
| 403 | `A0301` | 没有该操作权限 | toast + 按钮置灰 |
| 404 | `A0400` | 资源不存在 | 跳 404 / toast |
| 409 | `A0420` | 用户名已存在 | 表单提示 |
| 409 | `A0421` | 不允许删除该用户（超管或本人） | toast |
| 400 | `A0411` | 原密码错误 | 表单提示 |
| 409 | `A0430` | 存在子权限节点，无法删除 | toast |
| 409 | `A0431` | 角色已分配用户，无法删除 | toast |
| 409 | `A0440` | 权限编码已存在 | 表单提示 |
| 500 | `B0100` | 系统内部错误 | toast + 展示 traceId |
| 400 | `B0500` | 数据源连接失败 | 展示驱动返回的可读原因 |
| 404 | `B0501` | 数据源不存在 | toast |
| 400 | `B0502` | 数据源已禁用 | toast |
| 409 | `B0503` | 数据源被数据集引用，无法删除（`data.refCount`） | toast |
| 400 | `B0510` | SQL 语句为空 | 表单提示 |
| 400 | `B0511` | SQL 不被允许（非只读/多语句） | 展示违规关键字 |
| 400 | `B0512` | 缺少必填查询参数（`data.missing[]`） | 表单提示 |
| 504 | `B0513` | 查询执行超时 | toast |
| 500 | `B0514` | 查询执行失败（SQL 语法/列不存在等） | 展示数据库错误摘要 |
| 404 | `B0520` | 大屏不存在 | toast |
| 403 | `B0521` | 大屏未发布或已下线 | 投放页专用提示 |
| 404 | `B0522` | 模板不存在 | toast |
| 404 | `B0523` | 组合不存在 | toast |
| 404 | `B0524` | 资源不存在 | toast |
| 404 | `B0525` | 公告不存在 | toast |
| 404 | `B0526` | 字典类型不存在 | toast |
| 404 | `B0527` | 字典数据不存在 | toast |
| 404 | `B0528` | 部门不存在 | toast |
| 409 | `B0529` | 存在子部门，无法删除 | toast |
| 409 | `B0530` | 部门下存在用户，无法删除 | toast |
| 400 | `B0531` | 目标上级部门不合法（自身或其后代） | 表单提示 |
| 409 | `B0532` | 字典类型编码已存在 | 表单提示 |
| 409 | `B0533` | 同一字典类型下数据项键值已存在 | 表单提示 |
| 403 | `B0541` | 投放令牌无效或已失效 | 投放页展示「链接无效」页，不跳登录 |
| 403 | `B0542` | 请求的数据集未被该大屏引用 | 投放页组件级错误（该组件空态） |
| 405 | `A0405` | 请求方法不被允许（框架 `NoMethod` 兜底） | 前端调用错误，按本文档核对 method |
| 409 | `A0422` | 不允许修改或删除内置角色 | toast |
| 403 | `B0520` | **未激活授权**（框架授权门禁，见 §3.22.3） | 跳平台设置页导入授权文件；与 BI 域「大屏不存在」同码，按端点区分（见下方说明） |
| 403 | `B0540` | 超出授权配额限制（创建类接口，见 §1.1） | toast；提示已用 / 上限 |
| 403 | `B0543` | 当前授权版本未包含该功能（功能键判定，见 §3.22.2） | toast；提示升级版本 |
| 403 | `B0544` | 投放取数目标超出该屏引用范围（script/http 收紧，见 §3.19） | 投放页组件级错误（该组件空态） |
| 409 | `B0530` | 系统已完成初始化，禁止重复初始化（`POST /api/setup`） | 初始化向导提示 |
| 409 | `B0532` | 尚未配置数据库，请先配置数据库（`POST /api/setup` 引导模式） | 初始化向导提示 |
| 409 | `B0533` | 系统已完成初始化，禁止修改数据库配置（`POST /api/setup/db`） | 初始化向导提示 |

> **同码不同义（前端不得只看 code 判定语义）**：迁移后框架通用码（`backend/pkg/errcode`）与 BI 领域码
> （`bi/server/internal/bizcode`）在少数 5 位码上重复，但由**不同端点**返回，按端点/上下文区分：
>
> | code | 框架通用码 | BI 领域码 | 区分依据 |
> | --- | --- | --- | --- |
> | `B0520` | 403 未激活授权（授权门禁中间件） | 404 大屏不存在 | 非 §3.22.3 白名单的 `/api` 请求 → 授权门禁；`/api/screens/*`、`/api/publish/*` → 大屏 |
> | `B0530` | 409 系统已完成初始化（`POST /api/setup`） | 409 部门下存在用户，无法删除 | 初始化向导 vs `/api/depts/{id}` |
> | `B0532` | 409 尚未配置数据库（`POST /api/setup`） | 409 字典类型编码已存在 | 初始化向导 vs `/api/dicts/types` |
> | `B0533` | 409 已完成初始化，禁止改数据库配置（`POST /api/setup/db`） | 409 同一字典类型下数据项键值已存在 | 初始化向导 vs `/api/dicts/data` |

### 1.4 权限编码总表（唯一事实源）

编码规则 `<域>:<资源>:<动作>`；`type` 为权限点类型。种子数据必须与本表逐条一致。

迁移后权限目录由**两处种子**共同写入（顺序：框架内置模块先，BI 业务模块后），因此本表拆为两段：

- **框架域**：`backend/pkg/adminserver/builtin/rbac/seeds.go` 的 `SeedRbac`——工作台与系统管理下的
  用户 / 角色 / 权限 / 审计 / 设置节点，共 **25 条**（1 catalog + 6 menu + 18 action）；
- **BI 域**：`bi/server/internal/migrator/seed_biz_rbac.go` 的 `SeedBusinessRbac`——`bi:*` 业务域与
  `system:dept` / `system:dict` / `system:platform`，共 **62 条**（1 catalog + 10 menu + 51 action）。

两段合计 **87 条**。**两份前端权限字典必须与本表逐条同步**：`bi/web/src/types/permission.ts` 与
`frontend/admin-web/src/types/permission.ts`；`bi/server/internal/modules/contract_test.go` 的
`TestFrontendContractAlignment` 会在 `go test` 阶段硬断言「前端调用路径 → 后端路由表」与
「前端权限码 → 后端权限目录」双向一致，任一侧漂移即测试失败。

**迁移后消失的编码**：`system:setting:view`（框架的 `GET /api/settings` 只需登录，无查看权限码）与
旧节点 `system:dict:data`（字典动作只保留 `list/create/update/delete`）。前端不得再引用这两个编码。

#### 1.4.1 框架域（框架种子写入）

| type | code | 名称 | 路由 / 说明 |
| --- | --- | --- | --- |
| menu | `dashboard` | 工作台 | `/dashboard`（概览，独立于业务域、菜单排序最前；见 §3.20） |
| catalog | `system` | 系统管理 | `/system` |
| menu | `system:user` | 用户管理 | `/system/user` |
| action | `system:user:list` / `:create` / `:update` / `:delete` / `:status` / `:resetPwd` / `:assignRole` | 用户操作 | 见 §3.2 |
| menu | `system:role` | 角色管理 | `/system/role` |
| action | `system:role:list` / `:create` / `:update` / `:delete` / `:grant` | 角色操作 | 见 §3.3 |
| menu | `system:permission` | 权限管理 | `/system/permission` |
| action | `system:permission:list` / `:create` / `:update` / `:delete` | 权限操作 | 见 §3.4（框架已提供权限 CRUD） |
| menu | `system:audit` | 审计日志 | `/system/audit` |
| action | `system:audit:list` | 查询审计 | 见 §3.21 |
| menu | `system:setting` | 系统设置 | `/system/setting` |
| action | `system:setting:update` | 修改设置 | 见 §3.10（仅写操作有权限码，读取只需登录） |

#### 1.4.2 BI 域（BI 业务种子写入）

| type | code | 名称 | 路由 / 说明 |
| --- | --- | --- | --- |
| catalog | `bi` | 大屏管理 | `/bi` |
| menu | `bi:datasource` | 数据源管理 | `/bi/datasource` |
| action | `bi:datasource:list` / `:create` / `:update` / `:delete` / `:status` / `:test` / `:table` | 数据源操作 | 见 §3.5 |
| menu | `bi:dataset` | 数据集管理 | `/bi/dataset` |
| action | `bi:dataset:list` / `:create` / `:update` / `:delete` / `:preview` / `:query` | 数据集操作 | 见 §3.6 |
| menu | `bi:screen` | 大屏列表 | `/bi/screen` |
| action | `bi:screen:list` / `:view` / `:create` / `:update` / `:delete` / `:copy` / `:publish` / `:design` | 大屏操作 | 见 §3.7 |
| menu | `bi:template` | 模板管理 | `/bi/template` |
| action | `bi:template:list` / `:view` / `:create` / `:update` / `:delete` / `:use` | 模板操作 | 见 §3.13 |
| menu | `bi:composite` | 组合管理 | `/bi/composite` |
| action | `bi:composite:list` / `:view` / `:create` / `:update` / `:delete` / `:use` | 组合操作 | 见 §3.14 |
| menu | `bi:asset` | 资源管理 | `/bi/asset` |
| action | `bi:asset:list` / `:create` / `:update` / `:delete` | 资源操作 | 见 §3.15 |
| menu | `bi:announce` | 公告管理 | `/bi/announce` |
| action | `bi:announce:list` / `:create` / `:update` / `:delete` | 公告操作 | 见 §3.16 |
| menu | `system:dept` | 部门管理 | `/system/dept` |
| action | `system:dept:list` / `:create` / `:update` / `:delete` | 部门操作 | 见 §3.18 |
| menu | `system:dict` | 字典管理 | `/system/dict` |
| action | `system:dict:list` / `:create` / `:update` / `:delete` | 字典操作 | 见 §3.17 |
| menu | `system:platform` | 平台设置 | `/system/platform` |
| action | `system:platform:list` | 查看平台设置 | 见 §3.10（地图令牌 / 大屏默认） |
| action | `system:platform:update` | 授权管理（导入授权 / 更新验签公钥） | 见 §3.22.1；种子仅授 admin，自定义角色须管理员手动勾选 |

> **编码的强制点（迁移后核查结论）**：目录 / 菜单码（`system`、`bi`、`bi:screen`、`system:platform` 等）
> 由前端页面守卫与菜单过滤消费，**不下发到后端路由**；动作码中 `bi:composite:use`（组合拖入画布）与
> `system:platform:list` 目前**仅登记在前端字典 / 权限目录**、无后端路由引用；
> `bi:screen:copy` 仅用于前端「复制」按钮显隐，后端 `POST /api/screens/{id}/copy` 实际校验
> `bi:screen:create`（见 §3.1 #46）。新增或调整编码时必须同时改：后端种子 → 本表 → 两份前端字典 → 路由注册。
>
> 前端 `usePermission()` 与后端中间件都必须引用同一字符串常量集合，禁止按角色名判断（admin / operator / viewer）。
> 少数端点**只要求登录、不挂权限码**（如 `/api/roles/options`、`/api/depts/options`、`/api/dicts/data/options`、
> `/api/announcements/active`、`/api/screens/{id}/view`、`/api/preferences`、`/api/license*`），已在 §3.1 总表逐条标注。

---

## 2. 认证接口（AUTH）

> **迁移后归属**：`/api/auth/*` 全部由框架内置模块提供（登录/刷新/退出/资料/菜单在
> `backend/pkg/adminserver/builtin/auth`，SSO 在 `builtin/sso`），BI 侧不再有认证实现。
> 路径、响应包与主要载荷与迁移前一致，差异仅为下方新增/补齐的端点与字段：
> 新增 `PUT /api/auth/profile`（改本人资料）；`POST /api/auth/logout` 仍为需登录，并**落审计**（`action=logout`）。

### 2.1 登录

`POST /api/auth/login` — 免鉴权

```json
{ "username": "admin", "password": "Admin@123" }
```

`200`：

```json
{
  "code": "00000", "message": "ok",
  "data": {
    "accessToken": "eyJ...",
    "refreshToken": "eyJ...",
    "expiresIn": 7200,
    "tokenType": "Bearer",
    "user": { "id": 1, "username": "admin", "nickname": "超级管理员", "avatar": "" }
  }
}
```

失败：`A0210`（账号或口令错，不区分账号是否存在）、`A0213`（账号已被禁用）、`A0100`（参数缺失）。

### 2.2 其他认证接口

| 方法 | 路径 | 鉴权 | 请求 | 响应 data |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/refresh` | 免 | `{ "refreshToken": "eyJ..." }` | 同 2.1（`user` 字段省略） |
| POST | `/api/auth/logout` | 登录 | — | `null`（落审计，`action=logout`） |
| GET | `/api/auth/me` | 登录 | — | `{ id, username, nickname, avatar, email, phone, roles: string[], permissions: string[] }` |
| GET | `/api/auth/menus` | 登录 | — | `PermissionNode[]`（仅 catalog/menu，见 §2.4） |
| PUT | `/api/auth/password` | 登录 | `{ "oldPassword": "...", "newPassword": "..." }` | `null`；旧密码错 `A0411`；功能开关 `feature.allow_self_password=false` 时 `A0300`（“系统未启用用户自助修改密码功能”） |
| PUT | `/api/auth/profile` | 登录 | `{ "nickname": "...", "email": "...", "phone": "..." }` | `null`（落审计，改本人资料，不改口令与角色） |
| GET | `/api/preferences` | 登录 | — | `PreferenceResp`（见 §2.5） |
| PUT | `/api/preferences` | 登录 | `PreferenceReq`（见 §2.5，全量覆盖） | `PreferenceResp`；非法取值 `A0100`（字段级） |
| GET | `/api/features` | 登录 | — | `{ "<feature 键>": boolean }`（见 §2.7） |
| GET | `/api/setup/status` | 免 | — | 初始化状态（见 §2.6，同时在 License 白名单内） |
| POST | `/api/setup/db-test` / `/api/setup/db` / `/api/setup` | 免 | 见 §2.6 | 见 §2.6 |

> `/api/preferences` 只需登录、**不挂权限码**：它承载的是当前用户自己的界面外观，
> 任何能登录的账号都有权读写自己那一行，与角色/权限无关。
>
> `/api/features` 只需登录、**不挂权限码**：前端据此动态显示/隐藏入口；无授权环境下它也在
> License 白名单内，避免开关静默回落默认值。

### 2.3 Base OIDC SSO（可选，由共享 `sso` Module 提供）

BI 在 `cmd/server/main.go` 中**显式注册**共享 `adminserver/builtin/sso` Module（`modules.NewSSOModule`），
配置段为 `config.yaml` 的 `sso.*`，默认 `enabled=false`。启用时由 Base 作为 OIDC
Authorization Server，BI 只作为 OIDC Client；**禁用时路由依然注册**（`/auth/providers` 照常返回
`enabled=false`，`start` / `callback` / `exchange` 返回「provider is disabled」类错误）。
以下接口均为 `/api` 前缀、继续使用统一响应包：

| 方法 | 路径 | 鉴权 | 请求/说明 | 响应 |
| --- | --- | --- | --- | --- |
| GET | `/auth/providers` | 免 | 查询本地注册的 OIDC 身份源 | **数组** `[{ "id": "base", "name": "Base", "enabled": true }]`（BI 前端的 `sso.ts` 会把数组规整为 `{ providers, localLoginEnabled }`；单身份源实现，无多 provider 枚举） |
| GET | `/auth/sso/{provider}/start` | 免 | 浏览器导航；`provider` 必须等于配置的 `providerID`（默认 `base`）；`Origin` 必须在 `sso.allowedOrigins`；`redirect` 只能是站内安全相对路径 | 302 到 Base authorization endpoint |
| GET | `/auth/sso/{provider}/callback` | 免 | Base 回调；服务端完成 code/PKCE/nonce/state 校验（state 用后即废） | 302 到 `/sso/callback?ticket=...`（仅短时一次性 ticket） |
| POST | `/auth/sso/exchange` | 免 | `{ "ticket": "...", "redirect": "..." }`；只兑换 ticket，不接收/存储 IdP token | 与 2.1 相同语义的 BI 本地 `accessToken/refreshToken/expiresIn/user` |
| POST | `/auth/sso/logout` | 登录 | 结束本地 SSO 会话（清权限缓存 + 落审计）；不把机器 publish token 混入此接口 | `null` |

SSO 成功后仍必须经过 BI 的 `/auth/me`、`/auth/menus`、License 门禁、RBAC 与 quota；
外部 `groups` 只可经显式 `groupRoleMapping` 映射为本地角色，默认不自动开户（`AutoProvision=false`）、
不默认分配 `admin`，绝不直接授予 BI 权限。SSO 的本地双令牌由前端现有 auth store 持久化，URL 只保留
ticket；兑换成功后必须清理 callback query，StrictMode 不得重复兑换。Base client 需在 Base
中登记：`client_id=bi`、回调 `http://127.0.0.1:5181/api/auth/sso/base/callback`、允许
Origin `http://127.0.0.1:5181`（以及按需登记的 preview Origin）。

License/配额边界：SSO 不绕过授权门禁；无 License 时仍只允许 §3.22.3 白名单内的接口
（含 providers、start/callback/exchange 所在的 `/api/auth/` 前缀）与授权导入/状态接口；业务列表/
写接口继续按 License quota 裁剪或拒绝。机器发布使用独立的 publish token（`/api/publish/**`），
与用户 SSO ticket/access token 完全分离。

### 2.4 菜单树节点结构

```json
{
  "id": 10,
  "parentId": 0,
  "serviceId": 0,
  "serviceName": "",
  "name": "用户管理",
  "code": "system:user",
  "type": "menu",
  "route": "/system/user",
  "icon": "users",
  "sort": 10,
  "status": 1,
  "children": []
}
```

`type` ∈ `catalog | menu | action`；`/api/auth/menus` 已过滤掉 `action`。
`children` 恒为非 nil 数组（序列化为 `[]`，不是 `null`）。`serviceId` / `serviceName` 为框架的
「服务归属」字段：BI 未注册 `PermissionScope`，因此种子节点的 `serviceId` 恒为 `0`、`serviceName` 为空串。

### 2.5 用户个人偏好（界面外观）

承载主题设置抽屉的外观五维度（色彩预设 / 圆角 / 字体 / 顶栏高度 / 顶栏布局）与明暗、品牌选择，
每用户一行（`sys_user_preference`，`user_id` 唯一），实现跨设备跟随账号。
**迁移后由框架内置 `preference` 模块提供（路径与字段不变）**：白名单与校验在
`backend/pkg/adminserver/builtin/preference/service.go`；前端同步由框架的
`useAppearanceSync`（`@aluka/admin-web` 的 `appearance/sync_hook.ts`，在 `App.tsx` 中按登录用户挂载）负责。

`GET /api/preferences` 免参；`PUT /api/preferences` 为**全量覆盖**语义。

`PreferenceResp` / `PreferenceReq`（字段相同，请求体中 `headerHeight` / `headerLayout` 可为 `null`/缺省）：

| 字段 | 类型 | 取值 | 说明 |
| --- | --- | --- | --- |
| `palette` | string | `default` / `violet` / `teal` / `rose` / `amber` / `cyan` | 色彩预设 |
| `radius` | string | `none` / `subtle` / `medium` / `large` | 圆角档位 |
| `font` | string | `sans` / `serif` | 界面字体 |
| `mode` | string | `light` / `dark` / `eye` | 上次生效的明暗模式 |
| `brand` | string | `blue` / `orange` / `pink` | 品牌色 |
| `auto` | string | `"true"` / `"false"` | 是否跟随系统偏好 |
| `headerHeight` | integer\|null | `40`–`80` 的整数 | 应用顶栏高度（px）；缺省或 `null` 时服务端写为默认 `56` |
| `headerLayout` | string\|null | `segmented` / `continuous` | `segmented` 保留品牌与工具区竖向分隔；`continuous` 使用统一底色且隐藏分隔；缺省、`null` 或空串时写为默认 `segmented` |

**空串（`""`）是原有六个维度的合法取值，语义为「该维度未设置」**：新用户首次 GET 得到的就是
全空串对象，前端按维度回退本地值。`headerHeight` / `headerLayout` 由服务端分别返回默认值 `56` /
`segmented`；非法高度（区间外）或非法布局返回 `A0100` 并在 `fieldErrors` 中给出精确字段名
（`headerHeight` / `headerLayout`）。

> **与迁移前的差异**：`headerHeight` / `headerLayout` 缺失时**不再保留数据库现值**，而是按默认值
> `56` / `segmented` 覆盖写入——保存界面必须提交完整对象，不要把「缺省」当作「保持不变」。

取值白名单在后端框架的 `builtin/preference/service.go`，与前端 `chestnut` 的 theme 常量对齐；
**新增预设/档位只需改前端常量 + 后端白名单，不需要改表结构**。
非法取值返回 `A0100` 且带 `fieldErrors`（字段名即上表列名）。

### 2.6 初始化向导（setup，免鉴权）

框架内置 `setup` 模块（`backend/pkg/adminserver/builtin/setup`）提供「首次初始化」四步：
① 读状态 → ② 测试数据库连接 → ③ 保存数据库配置（可选自动重启）→ ④ 创建首个管理员账号。
四条路径全部免鉴权，且在 License 门禁白名单内（全新实例尚未持有授权）。

| 方法 | 路径 | 请求 | 响应 data |
| --- | --- | --- | --- |
| GET | `/api/setup/status` | — | `{ initialized, userCount, dbConfigured, driver, display }` |
| POST | `/api/setup/db-test` | 数据库表单（见下） | `{ ok: true, driver, display, latencyMs }` |
| POST | `/api/setup/db` | 同 db-test | `{ saved: true, restarting, driver, display }` |
| POST | `/api/setup` | `{ "username": "admin", "password": "Admin@123", "nickname": "系统管理员" }` | 用户视图（`UserView`，**不含令牌**；创建后回登录页） |

**GET /api/setup/status** 示例：

```json
{ "initialized": false, "userCount": 0, "dbConfigured": false, "driver": "", "display": "" }
```

- `dbConfigured=false` 表示引导模式（主配置 `database.driver` 为空，进程内 SQLite），必须先完成数据库配置；
- `display` 为脱敏展示串（不含口令），如 `"MySQL · 127.0.0.1:3306/bi"`。

**POST /api/setup/db-test 与 /api/setup/db 请求体**（结构化表单，不传裸 DSN；驱动白名单
`sqlite | mysql | postgres | sqlserver`）：

```json
// sqlite
{ "driver": "sqlite", "path": "data/bi.db" }
// 其余驱动（port 缺省按驱动默认：3306 / 5432 / 1433）
{ "driver": "mysql", "host": "127.0.0.1", "port": 3306, "database": "bi", "username": "root", "password": "xxx" }
```

- 连接失败返回 `B0100`（message 含可读原因，如「连接测试失败：...」）；驱动/必填项不合法返回 `A0100`（`fieldErrors.driver`）；
- `POST /api/setup/db` 写入覆盖文件 `server/configs/db.generated.yaml`（含口令，0600，**严禁入库**）；
  `server.autoRestart=true` 时响应 `restarting=true` 并在 300ms 后自动重启，前端应轮询
  `/api/setup/status` 等待恢复；**系统已初始化时返回 `B0533`**；
- `POST /api/setup` 在引导模式（未配置数据库）下返回 `B0532`，已初始化返回 `B0530`，
  用户名重复 `A0420`；口令强度、用户名校验规则同 §3.2。

### 2.7 特性开关（features）

`GET /api/features` —— 只需登录，返回**当前已启用特性字典**（`map[string]bool`）。响应同时给出
原始键与短键别名，前端择一消费：

```json
{
  "feature.audit_enabled": true,
  "audit_enabled": true,
  "feature.allow_self_password": true,
  "allow_self_password": true,
  "feature.strict_password_policy": false,
  "strict_password_policy": false,
  "feature.enable_tabs": true,
  "enable_tabs": true
}
```

- 键定义见 `backend/pkg/adminserver/feature/manager.go`：`feature.audit_enabled`（审计是否记录）、
  `feature.allow_self_password`（是否允许自助改密，关闭时 `PUT /api/auth/password` 返回 `A0300`）、
  `feature.strict_password_policy`（口令严格策略）、`feature.enable_tabs`（页签栏）；
- 站点信息（`site.name` / `site.base_url` / `site.description` / `site.contact` / `site.doc_url`）与
  特性键同存 `sys_setting`，通过 `GET/PUT /api/settings` 读写（见 §3.10）；
- 该端点无需权限码，且在白名单内（无授权环境也可读）。

---

## 3. 业务接口清单

### 3.1 接口总表

| # | 方法 | 路径 | 权限编码 | 说明 |
| --- | --- | --- | --- | --- |
| 1 | GET | `/healthz` | 免 | 健康检查（不在 `/api` 下） |
| 2 | GET | `/api/users` | `system:user:list` | 分页列表 |
| 3 | POST | `/api/users` | `system:user:create` | 新增 |
| 4 | GET | `/api/users/{id}` | `system:user:list` | 详情 |
| 5 | PUT | `/api/users/{id}` | `system:user:update` | 修改 |
| 6 | DELETE | `/api/users/{id}` | `system:user:delete` | 删除 |
| 7 | PUT | `/api/users/{id}/status` | `system:user:status` | 启停 |
| 8 | PUT | `/api/users/{id}/password` | `system:user:resetPwd` | 重置密码 |
| 9 | PUT | `/api/users/{id}/roles` | `system:user:assignRole` | 分配角色 |
| 10 | GET | `/api/roles` | `system:role:list` | 分页列表 |
| 11 | GET | `/api/roles/options` | 登录 | 下拉选项（仅需登录，不挂权限码） |
| 12 | POST | `/api/roles` | `system:role:create` | 新增 |
| 13 | PUT | `/api/roles/{id}` | `system:role:update` | 修改 |
| 14 | DELETE | `/api/roles/{id}` | `system:role:delete` | 删除 |
| 15 | GET | `/api/roles/{id}/permissions` | `system:role:list` | 角色已授权 ID |
| 16 | PUT | `/api/roles/{id}/permissions` | `system:role:grant` | 全量提交授权 |
| 17 | GET | `/api/permissions/tree` | `system:permission:list` | 权限树（含 action） |
| 18 | POST | `/api/permissions` | `system:permission:create` | 新增 |
| 19 | PUT | `/api/permissions/{id}` | `system:permission:update` | 修改 |
| 20 | DELETE | `/api/permissions/{id}` | `system:permission:delete` | 删除 |
| 21 | GET | `/api/datasources` | `bi:datasource:list` | 分页列表 |
| 22 | GET | `/api/datasources/options` | `bi:datasource:list` | 下拉（id/name/type） |
| 23 | GET | `/api/datasources/{id}` | `bi:datasource:list` | 详情（口令脱敏） |
| 24 | POST | `/api/datasources` | `bi:datasource:create` | 新增 |
| 25 | PUT | `/api/datasources/{id}` | `bi:datasource:update` | 修改 |
| 26 | DELETE | `/api/datasources/{id}` | `bi:datasource:delete` | 删除 |
| 27 | PUT | `/api/datasources/{id}/status` | `bi:datasource:status` | 启停 |
| 28 | POST | `/api/datasources/test` | `bi:datasource:test` | 未保存测试连接 |
| 29 | POST | `/api/datasources/{id}/test` | `bi:datasource:test` | 已存在测试连接 |
| 30 | GET | `/api/datasources/{id}/tables` | `bi:datasource:table` | 库表列表 |
| 31 | GET | `/api/datasets` | `bi:dataset:list` | 分页列表 |
| 32 | GET | `/api/datasets/options` | `bi:dataset:list` | 组件绑定用下拉（含 fields） |
| 33 | GET | `/api/datasets/{id}` | `bi:dataset:list` | 详情 |
| 34 | POST | `/api/datasets` | `bi:dataset:create` | 新增 |
| 35 | PUT | `/api/datasets/{id}` | `bi:dataset:update` | 修改 |
| 36 | DELETE | `/api/datasets/{id}` | `bi:dataset:delete` | 删除（被组件引用时返回 409 `B0503`，见 §3.6） |
| 37 | POST | `/api/datasets/analyze` | `bi:dataset:preview` | SQL 字段推断 |
| 38 | POST | `/api/datasets/{id}/preview` | `bi:dataset:preview` | 数据预览 |
| 39 | POST | `/api/datasets/{id}/query` | `bi:dataset:query`（或 `bi:screen:view`，范围受限） | 组件取数（只读访客口径见 §6.3） |
| 40 | POST | `/api/datasets/query/batch` | `bi:dataset:query`（或 `bi:screen:view`，范围受限） | 批量取数（同屏多组件） |
| 41 | GET | `/api/screens` | `bi:screen:list` | 分页列表 |
| 42 | POST | `/api/screens` | `bi:screen:create` | 新建 |
| 43 | GET | `/api/screens/{id}` | `bi:screen:view` | 详情（含组件） |
| 44 | PUT | `/api/screens/{id}` | `bi:screen:update` | 修改画布/基本信息 |
| 45 | DELETE | `/api/screens/{id}` | `bi:screen:delete` | 删除 |
| 46 | POST | `/api/screens/{id}/copy` | `bi:screen:create` | 复制（**后端路由校验 `bi:screen:create`**；前端「复制」按钮另按 `bi:screen:copy` 显隐，两者都需持有才能完成复制） |
| 47 | PUT | `/api/screens/{id}/status` | `bi:screen:publish` | 发布/下线/回草稿 |
| 48 | PUT | `/api/screens/{id}/widgets` | `bi:screen:design` | 组件全量保存 |
| 49 | POST | `/api/screens/{id}/widgets` | `bi:screen:design` | 新增单组件 |
| 50 | PUT | `/api/screens/{id}/widgets/{widgetId}` | `bi:screen:design` | 更新单组件 |
| 51 | DELETE | `/api/screens/{id}/widgets/{widgetId}` | `bi:screen:design` | 删除单组件 |
| 52 | GET | `/api/screens/{id}/view` | 登录 | 投放视图（仅 published，否则 `B0521`；终端观众不持有权限点，故不挂权限码） |
| 53 | POST | `/api/screens/{id}/thumb` | `bi:screen:update` | 上传简介图（multipart，≤5MB） |
| 54 | GET | `/api/files/screen/{name}` | 免 | 简介图静态访问（`<img>` 直连） |
| 55 | GET | `/api/screens/{id}/export` | `bi:screen:view` | 大屏导出（见 §3.11） |
| 56 | POST | `/api/screens/import` | `bi:screen:create` | 大屏导入（见 §3.12） |
| 57 | GET | `/api/templates` | `bi:template:list` | 模板分页列表 |
| 58 | POST | `/api/templates` | `bi:template:create` | 新建空白模板 |
| 59 | GET | `/api/templates/{id}` | `bi:template:view` | 模板详情（含组件快照） |
| 60 | PUT | `/api/templates/{id}` | `bi:template:update` | 修改模板 |
| 61 | DELETE | `/api/templates/{id}` | `bi:template:delete` | 删除模板 |
| 62 | POST | `/api/templates/from-screen/{screenId}` | `bi:template:create` | 从大屏另存为模板 |
| 63 | POST | `/api/templates/{id}/create-screen` | `bi:template:use` | 用模板新建大屏 |
| 64 | POST | `/api/templates/{id}/thumb` | `bi:template:update` | 上传模板缩略图（multipart，≤5MB） |
| 65 | GET | `/api/files/template/{name}` | 免 | 模板缩略图静态访问 |
| 66 | GET | `/api/composites` | `bi:composite:list` | 组合分页列表 |
| 67 | POST | `/api/composites` | `bi:composite:create` | 新建组合（直接提交组件数组） |
| 68 | GET | `/api/composites/{id}` | `bi:composite:view` | 组合详情（含相对坐标组件） |
| 69 | PUT | `/api/composites/{id}` | `bi:composite:update` | 修改组合（重命名/改类/替换组件） |
| 70 | DELETE | `/api/composites/{id}` | `bi:composite:delete` | 删除组合 |
| 71 | POST | `/api/composites/from-widgets` | `bi:composite:create` | 从组件数组另存为组合（设计器多选另存） |
| 72 | POST | `/api/composites/{id}/thumb` | `bi:composite:update` | 上传组合缩略图（multipart，≤5MB） |
| 73 | GET | `/api/files/composite/{name}` | 免 | 组合缩略图静态访问 |
| 74 | GET | `/api/assets` | `bi:asset:list` | 资源分页列表（keyword/kind 筛选） |
| 75 | POST | `/api/assets` | `bi:asset:create` | 上传资源（multipart，图片 ≤10MB / 视频·音频 ≤200MB，魔数校验） |
| 76 | PUT | `/api/assets/{id}` | `bi:asset:update` | 重命名 |
| 77 | DELETE | `/api/assets/{id}` | `bi:asset:delete` | 删除（软删 + 回收磁盘文件） |
| 78 | GET | `/api/files/asset/{name}` | 免 | 资源文件静态访问（`<img>`/`<video>` 直连） |
| 79 | GET | `/api/announcements` | `bi:announce:list` | 公告分页列表（keyword/status 筛选） |
| 80 | POST | `/api/announcements` | `bi:announce:create` | 新建公告 |
| 81 | PUT | `/api/announcements/{id}` | `bi:announce:update` | 修改公告（全字段补丁语义） |
| 82 | PUT | `/api/announcements/{id}/status` | `bi:announce:update` | 启用 / 停用公告 |
| 83 | DELETE | `/api/announcements/{id}` | `bi:announce:delete` | 删除公告（软删） |
| 84 | GET | `/api/announcements/active` | 登录 | 投放页轮询：某大屏当前生效的公告（时间窗 + 范围筛选） |
| 85 | GET | `/api/depts/tree` | `system:dept:list` | 部门树（含禁用节点，管理视图） |
| 86 | POST | `/api/depts` | `system:dept:create` | 新增部门（parentId=0 为根） |
| 87 | PUT | `/api/depts/{id}` | `system:dept:update` | 修改部门（parentId 不可指向自身或后代） |
| 88 | DELETE | `/api/depts/{id}` | `system:dept:delete` | 删除部门（有子部门 B0529 / 有用户 B0530） |
| 89 | GET | `/api/depts/options` | 登录 | 部门下拉（仅启用，含 pathName 全路径名） |
| 90 | GET | `/api/dicts/types` | `system:dict:list` | 字典类型分页列表（keyword/status） |
| 91 | POST | `/api/dicts/types` | `system:dict:create` | 新增字典类型（code 唯一且不可改） |
| 92 | PUT | `/api/dicts/types/{id}` | `system:dict:update` | 修改字典类型（不含 code） |
| 93 | DELETE | `/api/dicts/types/{id}` | `system:dict:delete` | 删除字典类型（级联软删其数据项） |
| 94 | GET | `/api/dicts/data?type=code` | `system:dict:list` | 某类型的全部数据项（sort 升序） |
| 95 | POST | `/api/dicts/data` | `system:dict:create` | 新增数据项（类型内 value 唯一） |
| 96 | PUT | `/api/dicts/data/{id}` | `system:dict:update` | 修改数据项 |
| 97 | DELETE | `/api/dicts/data/{id}` | `system:dict:delete` | 删除数据项（软删） |
| 98 | GET | `/api/dicts/data/options?type=code` | 登录 | 业务下拉取数（仅启用项 label/value） |
| 99 | GET | `/api/publish/screens/{codeOrId}/view?token=` | 免（投放令牌） | 投放视图（匿名，仅 published，见 §3.19） |
| 100 | POST | `/api/publish/screens/{codeOrId}/query/batch` | 免（投放令牌） | 投放页批量取数（body 带 `token`；仅限该大屏引用的数据集） |
| 101 | GET | `/api/publish/screens/{codeOrId}/announcements?token=` | 免（投放令牌） | 投放页公告（时间窗 + 范围筛选，同 #84） |

**迁移后补登记端点**（这些路径一直存在，此前总表遗漏；权限码逐条取自路由注册代码）：

| # | 方法 | 路径 | 权限编码 | 说明 |
| --- | --- | --- | --- | --- |
| 102 | GET | `/api/screens/categories` | `bi:screen:list` | 大屏类别下拉：`{ "categories": string[] }` |
| 103 | GET | `/api/screens/{id}/widgets` | `bi:screen:view` | 只读组件数组（`z` 升序，等价于详情里的 `widgets`） |
| 104 | GET | `/api/templates/categories` | `bi:template:list` | 模板类别下拉：`{ "categories": string[] }` |
| 105 | GET | `/api/composites/categories` | `bi:composite:list` | 组合类别下拉：`{ "categories": string[] }` |
| 106 | POST | `/api/datasets/test-script` | `bi:dataset:preview` | 脚本数据集在线调试（见 §3.6） |
| 107 | POST | `/api/datasets/{id}/execute` | `bi:dataset:query` | 动态数据集执行（供大屏与外部 HTTP 调用，见 §3.6） |
| 108 | POST | `/api/screens/{id}/publish-token/reset` | `bi:screen:publish` | 重置投放令牌：旧令牌立即失效，响应返回新令牌一次（见 §3.7） |
| 109 | POST | `/api/screens/{id}/publish-token/revoke` | `bi:screen:publish` | 撤销投放令牌：清空令牌，旧链接立即 403（见 §3.7） |

> **框架域接口不在本表**：工作台（§3.20）、审计（§3.21）、授权管理与授权门禁（§3.22）、
> 认证 / 初始化向导 / 特性开关（§2）、用户 / 角色 / 权限（§3.2~§3.4）、系统设置（§3.10）
> 由框架内置模块提供，路径与载荷见各自章节；本表只登记 BI 业务域与文件静态访问接口。

### 3.2 用户

> **迁移后归属**：由框架内置 `rbac` 模块提供（`builtin/rbac/handler_user.go` / `service_user.go`），
> 路径与权限码不变，载荷以下方 DTO 为准。

`GET /api/users?page=1&pageSize=20&username=ad&nickname=&status=1&roleId=2&deptId=3`

查询参数（均精确匹配、可组合）：`username`、`nickname`、`status`、`roleId`、`deptId`，外加 §1.1 的分页参数。

列表项 / 详情（`UserView`，**不含 password 任何形态**）：

```json
{
  "id": 1, "username": "admin", "nickname": "超级管理员",
  "email": "admin@bi.local", "phone": "13800000000", "avatar": "",
  "status": 1, "deptId": 1, "remark": "种子账号，用于联调与演示",
  "roles": [{ "id": 1, "code": "admin", "name": "超级管理员" }],
  "lastLoginAt": "2026-08-28T02:11:00Z",
  "createdAt": "2026-08-28T00:00:00Z", "updatedAt": "2026-08-28T00:00:00Z"
}
```

- `roles` 为**精简对象数组** `[{ id, code, name }]`（不是字符串数组）；
- `lastLoginAt` 为 `null`（从未登录）或 RFC3339；
- 角色下拉走 `GET /api/roles/options`（见 §3.3）。

`POST /api/users`（201）：

```json
{ "username": "zhang3", "password": "Zhang@123", "nickname": "张三",
  "email": "", "phone": "", "status": 1, "deptId": 3, "remark": "", "roleIds": [2] }
```

`PUT /api/users/{id}`（200）：同上去掉 `username` / `password`（用户名不可改，口令修改走 #8 或
`PUT /api/auth/password`）；`roleIds` 为**全量替换**。

校验（不满足 → `A0100` + `fieldErrors`）：

| 字段 | 规则 |
| --- | --- |
| `username` | 仅新建时校验：2–32 位字母 / 数字 / `_` `.` `-`；重复 → `A0420` |
| `password` | 仅新建时校验：≥8 位且同时含大写、小写、数字；重置走 #8 |
| `roleIds` | `POST` 必须至少一个；`PUT` 允许空数组（清空角色）；引用不存在的角色 → `A0100`（`fieldErrors.roleIds`） |
| `status` | 仅接受 `0` / `1`（缺省 `1`） |
| `deptId` | 见下方说明 |

> **`deptId` 语义（框架 `UserOrgUnitValidator` + BI `OrgUnitGate`）**：`0` 或省略表示**未分配部门**，
> 直接放行；非 0 值必须是 `sys_dept` 中真实存在的部门，否则 `A0100`（`fieldErrors.deptId = "部门不存在"`）。
> 校验器由 BI 的 `modules.NewOrgUnitGate()` 提供并在 `basic` 模块装配期回填部门仓储；
> **未回填时按「不存在」处理（失败关闭）**，任何非 0 `deptId` 都会被拒。
> 列表筛选 `deptId` 为**精确匹配**（不含子部门）。

`PUT /api/users/{id}/status`：`{ "status": 0 }`；内置超管（`id=1`）不可禁用 → `A0421`。
`PUT /api/users/{id}/password`：`{ "password": "NewPwd@123" }`（口令强度同上）。
`PUT /api/users/{id}/roles`：`{ "roleIds": [2, 3] }`（全量替换）。
`DELETE /api/users/{id}`：软删；内置超管或本人 → `A0421`。

### 3.3 角色

> **迁移后归属**：框架内置 `rbac` 模块（`builtin/rbac/handler_role.go` / `service_role.go`）。
> 路径与权限码不变；载荷差异见下（`GET /roles/{id}/permissions` 的响应形状**已变更**）。

`GET /api/roles?page=1&pageSize=20&code=&name=&status=1`（分页参数见 §1.1）。

列表项 / 详情（`RoleView` = 角色实体 + `userCount`）：

```json
{ "id": 2, "code": "operator", "name": "运营人员", "remark": "基础运维管理（内置）",
  "status": 1, "sort": 20, "builtin": true, "userCount": 3,
  "createdAt": "2026-08-28T00:00:00Z", "updatedAt": "2026-08-28T00:00:00Z" }
```

`GET /api/roles/options`（#11，登录即可）→ `[{ "id": 2, "code": "operator", "name": "运营人员" }]`（数组，非分页）。

`POST /api/roles`（201）/ `PUT /api/roles/{id}`（200）：`{ "code": "ops", "name": "运营", "remark": "", "status": 1, "sort": 30, "permissionIds": [11,12,13] }`

- `name` 必填 1–64 字符（`A0100`）；`code` 新建必填、修改时可省略（省略即不改）；
- `permissionIds` 可选：提供即**全量授权**（等同 #16）；节点 id 必须全部存在，否则 `A0100`（`fieldErrors.permissionIds`）；
- `code` 重复 → `A0440`；
- **内置角色**（`builtin=true`）：`code` 不可修改、不可禁用、不可删除（`A0422`），但可调整权限集合。

`PUT /api/roles/{id}/permissions`：`{ "permissionIds": [1,2,3] }` → `data: null`（全量替换，未列出即撤销，立即失效权限缓存）。

`GET /api/roles/{id}/permissions` → `{ "permissionIds": [1, 2, 3] }`（无内容时为 `[]`）。

> 说明：该响应的形状由框架 `builtin/rbac/handler_role.go` 固定为对象（前端按 `permissionIds` 回填授权树）。
> 曾一度返回裸数组，已修正——若在别处见到「数据是数组」的旧描述，以本节为准。

### 3.4 权限

> **迁移后归属**：框架内置 `rbac` 模块（`builtin/rbac/handler_permission.go` / `service_permission.go`）。
> 框架**已提供权限节点的增删改**（`POST` / `PUT` / `DELETE`），路径与权限码同总表 #17~#20。

`GET /api/permissions/tree`（#17，`system:permission:list`）→ `{ "tree": PermissionNode[] }`
（含 `action`，供授权树勾选；节点结构见 §2.4）。可选查询参数 `serviceId` 直接按 `service_id` 过滤：
不传 = 全部；传 `0` = 仅 `serviceId=0` 的节点（**BI 的全部种子节点都属于此类**）；传非 0 值 =
仅该服务下的节点（BI 未注册 `PermissionScope`，默认无此类节点，返回空树）。非数字返回 `A0100`。

`POST /api/permissions`（#18，201）：

```json
{ "parentId": 3, "serviceId": 0, "name": "新增用户", "code": "system:user:create",
  "type": "action", "route": "", "icon": "", "sort": 1, "status": 1 }
```

`PUT /api/permissions/{id}`（#19，200）：请求体同上；`code` 重复 → `A0440`。

`DELETE /api/permissions/{id}`（#20）：软删；节点下仍有子节点 → `A0430`（“该节点下仍有子权限节点，请先删除下级”）。

校验（不满足 → `A0100` + `fieldErrors`）：

| 字段 | 规则 |
| --- | --- |
| `name` | 必填，≤64 字符 |
| `code` | 必填，≤128 字符，全局唯一（`uk_perm_code`） |
| `type` | 仅接受 `catalog` / `menu` / `action` |
| `route` | `type=menu` 时必填；≤128 字符 |
| `icon` | ≤64 字符 |
| `status` | 仅接受 `0` / `1`（缺省 `1`） |

> **权限目录的唯一事实源仍是 §1.4**：通过本接口新增的节点也必须同步登记到 §1.4 与两份前端权限字典，
> 否则 `contract_test.go` 的权限码断言或前端按码判断会漂移。

### 3.5 数据源

`POST /api/datasources`（MySQL）：

```json
{
  "name": "示例业务库", "type": "mysql",
  "host": "127.0.0.1", "port": 3306, "username": "root", "password": "secret",
  "databaseName": "demo", "schemaName": "",
  "extraParams": "charset=utf8mb4&parseTime=True&loc=Local",
  "status": 1, "remark": ""
}
```

`POST /api/datasources`（SQLite）：

```json
{ "name": "本地演示库", "type": "sqlite", "filePath": "data/demo.db", "status": 1 }
```

响应（所有数据源接口统一脱敏）：

```json
{
  "id": 1, "name": "示例业务库", "type": "mysql",
  "host": "127.0.0.1", "port": 3306, "username": "root", "password": "******",
  "databaseName": "demo", "schemaName": "", "filePath": "", "extraParams": "",
  "status": 1, "remark": "", "datasetCount": 4, "creatorId": 1,
  "createdAt": "...", "updatedAt": "..."
}
```

| 类型 | 必填字段 |
| --- | --- |
| `mysql` | host, port, username, databaseName |
| `postgres` | host, port, username, databaseName |
| `sqlserver` | host, port, username, databaseName |
| `sqlite` | filePath |
| `http` | host (作为 Base URL，如 `https://api.example.com` 或 `http://127.0.0.1:8080`)，password 可选（存 API Token） |

`PUT` 时 `password` 传空字符串或 `"******"` 表示**不修改**已存口令。

`POST /api/datasources/test`：请求体同 `POST /api/datasources`（`id` 可选，若带 `id` 且口令为掩码则复用库中口令）。

```json
{ "success": true, "elapsedMs": 42, "serverInfo": "HTTP/1.1 200 OK", "reason": "" }
```

`GET /api/datasources/{id}/tables` → `{ "tables": [{"name": "sales", "schema": "demo", "comment": "销售"}] }`（HTTP 数据源返回空数组）。

### 3.6 数据集

`POST /api/datasets`（SQL 模式）：

```json
{
  "name": "月度销售额", "datasourceId": 2, "remark": "",
  "sqlText": "SELECT month, amount FROM sales WHERE year = :year ORDER BY month",
  "params": [{"name": "year", "label": "年份", "defaultValue": "2026", "required": true}],
  "status": 1
}
```

`POST /api/datasets`（HTTP / Web API 模式，`datasourceId` 指向 http 数据源）：

```json
{
  "name": "实时天气接口", "datasourceId": 3, "remark": "",
  "sqlText": "/v1/weather?city=:city",
  "params": [{"name": "city", "label": "城市", "defaultValue": "Beijing", "required": true}],
  "status": 1
}
```

响应：

```json
{
  "id": 3, "name": "月度销售额", "datasourceId": 2, "datasourceName": "本地演示库",
  "datasourceType": "sqlite", "sqlText": "...",
  "params": [...], "fields": [{"name": "month", "dataType": "TEXT"}, {"name": "amount", "dataType": "REAL"}],
  "status": 1, "creatorId": 1, "createdAt": "...", "updatedAt": "..."
}
```

`POST /api/datasets/analyze`：`{ "datasourceId": 2, "sqlText": "SELECT 1 AS a", "params": {} }` → `{ "fields": [{"name":"a","dataType":"INTEGER"}] }`。

`POST /api/datasets/{id}/preview`：`{ "params": {"year":"2026"}, "limit": 50 }` → QueryResult（§5）。

`POST /api/datasets/test-script`（脚本数据集在线调试，DOC-04 §3.6）：
- 请求：`{ "script": "const data = [{ name: '北京', value: 100 }]; return data;", "params": { "factor": 2 } }`
- 脚本运行时内置能力（与数据集保存后的正式执行同一引擎）：
  - `params`：数据集参数对象（`params.year` 等）；
  - `console.log / warn / error`：输出捕获至响应 `logs`；
  - `http.get(url, headers?)` / `http.post(url, body?, headers?)`：仅 http/https 协议，响应自动 JSON 解析（10MB 上限）；
  - `db.query(datasourceId, sql, params?)`：在**数据库类型数据源**（mysql / postgres / sqlserver / sqlite）上执行只读查询。SQL 强制过安全网关（仅单条 `SELECT`/`WITH`，`:name` 经 BindParams 参数化绑定），受脚本超时与 `query.maxRows` 行数上限约束；script / http 类型数据源拒绝执行。返回 `{ columns, rows, total, truncated, elapsedMs }`，`truncated=true` 表示行数已达 maxRows 截断（聚合前需注意）；
  - 执行语义（三选一，均可用）：① 顶层 `return <值>`；② 定义 `function main(params)`，引擎自动调用一次（脚本已自行调用时不重复执行）；③ 以表达式语句结尾，取该表达式值。三者都未产出结果时报 `B0514`「脚本未返回数据」，不再静默返回空集；
  - 返回值支持：对象数组 / 二维数组（可含表头行）/ 单个对象（单记录或字典）/ `{ columns, rows }` 标准结构 / 任意标量，服务端统一规整为 QueryResult；
  - **嵌套对象扁平化（jsonPath 绑定语义）**：自动推断列时（未显式声明 `{columns, rows}` 结构），行内嵌套对象被递归展开为点路径叶列——`{ start: { metric: 'Stars', count: 42 } }` 产出列 `start.metric`（STRING）与 `start.count`（NUMBER），组件属性面板直接以 `start.count` 形式的 jsonPath 字段绑定取值；数组与非空对象之外的复合值保留为叶值，列类型标注为 `ARRAY`（前端以 JSON 文本展示）；显式声明 `{columns, rows}` 标准结构时不做扁平化，保持原样。
- **信任模型**：`db.query` 面向数据集编排者（需 dataset 编辑 / `bi:dataset:preview` 权限），可访问任意已启用数据库数据源、不限于本数据集绑定的数据源——这是跨源聚合的既定能力；如需收敛，应通过角色授权限制可编辑数据集的人群。
- 返回对象示例：`return { title: '总销售额', value: 12800, yoy: 0.23 };`（单记录对象 → 1 行，字段自动推断）；字典对象 `return { '北京': 500, '上海': 780 };` 亦规整为可绑定数据。
- 嵌套对象示例（扁平化为点路径叶列，组件按 jsonPath 绑定）：

```json
{
  "script": "return { start: { metric: 'Stars 关注度', count: 1024 }, forks: { metric: 'Forks 衍生分支', count: 128 } };",
  "params": {}
}
```

响应 `result`：
```json
{
  "columns": [
    {"name": "forks.count", "dataType": "NUMBER"},
    {"name": "forks.metric", "dataType": "STRING"},
    {"name": "start.count", "dataType": "NUMBER"},
    {"name": "start.metric", "dataType": "STRING"}
  ],
  "rows": [{"forks.count": 128, "forks.metric": "Forks 衍生分支", "start.count": 1024, "start.metric": "Stars 关注度"}],
  "total": 1
}
```
- 查询数据库示例：

```json
{
  "script": "const r = db.query(2, 'SELECT month, amount FROM sales WHERE year = :year ORDER BY month', { year: 2026 });\nconsole.log('rows =', r.total);\nreturn r.rows;",
  "params": {}
}
```

- 响应：
```json
{
  "code": "00000",
  "message": "ok",
  "data": {
    "result": {
      "columns": [{"name": "name", "dataType": "TEXT"}, {"name": "value", "dataType": "NUMBER"}],
      "rows": [{"name": "北京", "value": 200}],
      "total": 1
    },
    "logs": ["console.log 输出内容"],
    "durationMs": 12
  }
}
```

`POST /api/datasets/{id}/execute`（动态数据集执行端点，供大屏与外部 HTTP 调用）：
- 请求：`{ "params": { "year": "2026", "region": "华东" }, "limit": 100 }`
- 响应：`{ "code": "00000", "message": "ok", "data": QueryResult }`

`DELETE /api/datasets/{id}` 被组件引用时返回 HTTP 409 + `code: "B0503"` + `{ "refCount": 5 }`。

### 3.7 大屏

`POST /api/screens`：

```json
{ "name": "销售总览", "category": "销售", "width": 1920, "height": 1080,
  "bgColor": "#0b1a33", "bgImage": "", "thumb": "", "fitMode": "scale",
  "theme": "dark", "refreshInterval": 0, "remark": "" }
```

`GET /api/screens/{id}` → `ScreenDetail`：

```json
{
  "id": 1, "name": "销售总览", "code": "scr_1", "category": "销售",
  "width": 1920, "height": 1080, "bgColor": "#0b1a33", "bgImage": "",
  "thumb": "/api/files/screen/8f2c9e1a-....png",
  "fitMode": "scale", "theme": "dark", "refreshInterval": 0,
  "status": "published", "publishAt": "2026-08-28T02:00:00Z",
  "ownerId": 1, "ownerName": "超级管理员", "remark": "",
  "createdAt": "...", "updatedAt": "...",
  "widgets": [ /* Widget，见 §6.1，按 z 升序 */ ]
}
```

字段补充：

- `thumb` 简介图 URL：空串表示未设置；非空时恒为 `/api/files/screen/{name}` 形态（`name` 为服务端生成的 UUID 文件名）。列表卡片与编辑弹窗用它做封面展示，背景色 `bgColor` 作为加载失败/未设置时的回落。
- `PUT /api/screens/{id}` 为**全量替换**语义：调用方（列表编辑弹窗、设计器保存）必须显式携带当前 `thumb`，省略即视为清空（服务端同步删除旧图文件）。

`POST /api/screens/{id}/thumb`（#53，`multipart/form-data`，字段名 `file`）：

- 允许类型：png / jpg / jpeg / gif / webp，按文件头魔数探测而非信任扩展名；单文件 ≤ 5MB，超限或类型不符返回 `A0100`（`data` 含 `field: "file"`）；大屏不存在返回 `B0520`；
- 服务端以 UUID 重命名落盘至 `data/uploads/screen/`，更新 `thumb` 列并**尽力删除旧图文件**（磁盘失败不阻断响应）；
- 成功返回 `{ "code": "00000", "data": { "thumb": "/api/files/screen/<uuid>.png" } }`。

`GET /api/files/screen/{name}`（#54，免鉴权）：

- `name` 仅接受 `UUID.(png|jpg|jpeg|gif|webp)` 形态，其余（含路径穿越）返回 404；
- 响应带 `Content-Type`（按扩展名）与 `Cache-Control: public, max-age=86400`。

`PUT /api/screens/{id}/status`：`{ "status": "published" }`，取值 `draft | published | offline`。发布成功返回 `{ "status": "published", "publishAt": "...", "previewPath": "/screen/<uuid>/view", "publishToken": "<48 位十六进制>" }`；当该屏引用了 `script`/`http` 数据集时，响应另带 `warnings: string[]` 强警告（逐条点名数据集与投放收紧口径，前端须显著展示），无此类数据集时不返回该字段。警告只在发布动作（含对已发布屏重复提交 `published`）时出现，存量已发布屏的收紧本身立即生效、不依赖重新发布（发行大屏使用唯一的 UUIDv4 `code` 作为公开访问路径，防止自增 ID 遍历；投放接口 `GET /api/screens/{codeOrId}/view` 同时向下兼容数字 ID 查询）。

**投放令牌（`publishToken`）规则**（§3.19 的免登录通道凭据）：

- 生成时机：当且仅当**状态为 `published` 且 `publishToken` 为空**时生成一次（`crypto/rand` 24 字节 → 48 位小写十六进制，192 bit 熵）；令牌非空时发布操作**不重置**，所以对已发布大屏重复提交 `published` 是幂等操作（不刷新 `publishAt`）、已分发的链接长期稳定；该判定同时给「升级前已发布、令牌为空」的存量大屏留了补发路径——重新提交一次 `published` 即可拿到令牌。演示大屏的令牌也由种子数据现场随机铸造，仓库里不存在任何写死的投放令牌；
- 生命周期（决策 D4：永不过期，但可重置/撤销，不设过期字段）：令牌不自动过期；泄漏处置走重置/撤销（下条），状态机另行承担访问控制——大屏被置为 `offline` 或 `draft` 后，§3.19 全部投放端点立即返回 `B0521`（投放链接不可访问），重新发布后原令牌恢复可用（未重置/撤销时）；
- 重置/撤销（#108/#109，权限码 `bi:screen:publish`，与发布同权，均落审计 `screen.publishTokenReset` / `screen.publishTokenRevoke`，审计详情不含令牌明文）：`POST /api/screens/{id}/publish-token/reset` 无请求体，铸新令牌覆盖旧令牌（任意状态可重置），旧链接立即 `403 B0541`，响应 `{ "status", "previewPath", "publishToken" }` 返回新令牌一次；`POST /api/screens/{id}/publish-token/revoke` 无请求体，清空令牌，旧链接立即 `403 B0541`，响应同形且 `publishToken` 为空串；撤销后投放链接不可恢复，须重置令牌（或下线后重新发布铸新令牌）。大屏不存在 → `B0520`；无权限码 → 403。令牌校验走常量时间比较；
- 可见范围：明文 `publishToken` **只出现在发布动作响应**（`PUT /api/screens/{id}/status` 置 `published`，含对已发布大屏的幂等重复提交）与重置响应中，**列表项与详情均不回明文令牌**，只回布尔 `hasPublishToken`（是否持有令牌，供前端判断链接可用性/撤销状态）；复制大屏清令牌，副本发布时铸新令牌，与源屏不共享。前端拼投放链接须经发布动作取得令牌后拼接（`${origin}/screen/{codeOrId}/view?token=` + 令牌）；依赖列表/详情接口取令牌的外部脚本须改走发布/重置响应。

`GET /api/screens` 列表项不含 `widgets`，额外含 `widgetCount`。

### 3.8 组件全量保存

`PUT /api/screens/{id}/widgets`

```json
{ "widgets": [ { "tempId": "w-a1b2", "type": "line", "name": "月度销售额",
    "x": 40, "y": 100, "w": 620, "h": 320, "z": 1, "locked": false, "hidden": false,
    "option": { }, "dataConfig": { } } ] }
```

| 字段 | 语义 |
| --- | --- |
| 携带 `id` | 更新该组件（后端按 id 匹配） |
| 携带 `tempId` 而无 `id` | 新建，后端生成 id |
| 两者都无 | 视为新建，后端用 `uuid` 生成 tempId 回填 |
| 数据库中未出现在本次提交里的组件 | 删除 |

响应：`{ "widgets": [ /* 保存后的完整组件（已回填 id，保留 tempId 供前端映射） */ ] }`

### 3.9 地图与天地图服务

`GET /api/map/tianditu/config`（**免鉴权**，投放页地图物料直连；但仍在授权门禁内，见 §3.22.3）—— 获取系统级天地图配置与瓦片规则。

响应：

```json
{
  "defaultToken": "8a...",
  "tileUrls": {
    "vec": "https://t{s}.tianditu.gov.cn/vec_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=vec&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
    "cva": "https://t{s}.tianditu.gov.cn/cva_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cva&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
    "img": "https://t{s}.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
    "cia": "https://t{s}.tianditu.gov.cn/cia_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cia&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
    "ter": "https://t{s}.tianditu.gov.cn/ter_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ter&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}",
    "cta": "https://t{s}.tianditu.gov.cn/cta_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=cta&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={token}"
  },
  "subdomains": ["0", "1", "2", "3", "4", "5", "6", "7"]
}
```

`POST /api/map/tianditu/verify`（**登录即可**，不挂权限码；写操作语义但只做连通性校验）—— 校验天地图 Token 有效性。

请求：`{ "token": "8a9b..." }`

响应：

```json
{
  "valid": true,
  "elapsedMs": 45,
  "message": "天地图服务连接正常"
}
```

`GET /api/map/geojson/:adcode`（**免鉴权**）—— 获取行政区划 GeoJSON 边界数据（如 `100000` 全国）。

响应：标准 GeoJSON FeatureCollection 对象。

### 3.10 系统设置

迁移后 `sys_setting` 的**唯一 owner 是框架内置 `setting` 模块**；BI 的平台设置（地图 / 通用 / 大屏默认）
复用同一张表，由 `bi/server/internal/service/platform_settings.go` 提供「内置默认值 + 库内覆盖」的合并视图。
因此设置域分两部分。

#### 3.10.1 平台设置（BI 自有键 `map.*` / `general.*` / `screen.*`）

`GET /api/settings/platform`（**登录即可**，不挂权限码）—— 读取合并后的全量平台设置：

```json
{
  "settings": {
    "map.tianditu.token": "8a1e2f759600e236a2222272e023b477",
    "map.tianditu.defaultLayer": "vec",
    "map.tianditu.defaultFilter": "dark-tech",
    "map.tianditu.defaultCenter": "",
    "general.title": "BI 大屏系统",
    "general.copyright": "",
    "screen.defaultWidth": "1920",
    "screen.defaultHeight": "1080",
    "screen.defaultBgColor": "#0b1a33",
    "screen.defaultFitMode": "scale"
  }
}
```

- 键与内置默认值集中在 `service/platform_settings.go` 的 `platformDefaults()`：**未落库的键返回内置默认值**，
  库内同键行优先，因此设置页首次打开即有可用值；
- 响应外层固定为 `{ "settings": { ... } }`（不是按分组嵌套的 `map` / `general` / `screen` 三个子对象）。

**写：统一走框架 `PUT /api/settings`**（权限码 `system:setting:update`），平台键放在 `settings` 子对象里，
框架会把它**展平**为逐键写入：

```json
{ "settings": { "map.tianditu.token": "custom-token-123456", "general.title": "企业级智能监控中心" } }
```

响应为框架的统一设置响应（`list` / `map` / `siteName` / `baseUrl` / `description` / `contact` / `docUrl`）——
**旧版的 `{ "updatedCount": N }` 已不存在**，前端只按请求成功处理。

`GET /api/settings/public`（**免鉴权**）—— 只回 `general.*` 键，供登录前读取站点信息：

```json
{ "general.title": "BI 大屏系统", "general.copyright": "" }
```

#### 3.10.2 框架设置（站点信息 `site.*` 与功能开关 `feature.*`）

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/settings` | 登录 | 返回 `{ list: SysSetting[], map: { [key]: value }, siteName, baseUrl, description, contact, docUrl }`；可选 `?category=` 过滤 `list` |
| PUT | `/api/settings` | `system:setting:update` | 请求体为键值对象：识别 `siteName` / `baseUrl` / `description` / `contact` / `docUrl`、`settings` 子对象、`items`/`list` 数组，其余键按原样作为设置键写入（如 `"feature.audit_enabled": true`）；落审计 `setting.update` |
| GET | `/api/features` | 登录 | 已启用特性字典（见 §2.7） |

- `PUT /api/settings` 请求体不能为空 → `A0100`（`fieldErrors.body`）；`siteName` ≤64 字符、`baseUrl` 必须以 `http://` 或 `https://` 开头，违规 → `A0100`（字段级）；
- **`GET /api/settings` 只需登录，`system:setting:view` 已不存在**（见 §1.4）；写入固定用 `system:setting:update`；
- `/api/settings`（含 `/api/settings/platform`、`/api/settings/public`）与 `/api/features` 均在 License 白名单内（§3.22.3）；
- **`license.*` 为保留键**（授权原文/验签公钥）：通用设置接口禁止读写——`GET /api/settings` 与 `GET /api/settings/platform` 不回该前缀键，`PUT /api/settings` 命中即整请求拒绝 `A0100`；授权只能经 §3.22.1 专用端点（`system:platform:update`）维护。

---

### 3.11 大屏导出

`GET /api/screens/{id}/export`（#55，需要 `bi:screen:view` 权限）—— 导出大屏元数据与全量组件为 JSON 迁移载荷。

响应（统一响应包的 `data` 字段，前端据此生成 JSON 文件下载）：

```json
{
  "version": "1",
  "exportedAt": 1788169600000,
  "screen": {
    "name": "销售数据总览",
    "category": "默认",
    "width": 1920,
    "height": 1080,
    "bgColor": "#0b1a33",
    "bgImage": "",
    "fitMode": "scale",
    "theme": "dark",
    "refreshInterval": 0,
    "remark": ""
  },
  "widgets": [
    {
      "id": 11,
      "type": "bar",
      "name": "柱状图",
      "x": 100, "y": 200, "w": 480, "h": 300, "z": 0,
      "locked": false, "hidden": false,
      "option": { },
      "dataConfig": { "kind": "static", "value": { } }
    }
  ]
}
```

约定：

- `version` 恒为 `"1"`（导入侧按版本白名单校验，为将来格式演进预留）；
- `widgets` 按 `z` 升序，字段结构同 §5.1 组件载荷（`id` 为来源环境主键，仅作参考）；
- `screen` 不含 `thumb`（简介图文件不跨环境迁移）、`code`、`status`、`owner`；
- 大屏不存在 → `B0520`。

### 3.12 大屏导入

`POST /api/screens/import`（#56，需要 `bi:screen:create` 权限）—— 将 §3.11 导出的 JSON 载荷导入为**新建**大屏（一律 `draft`）。

请求体：§3.11 的 `data` 结构（`version` / `screen` / `widgets`）。

行为约定：

- 新大屏：新 `code`、`owner` = 当前用户、`status = draft`；名称与现有大屏冲突时自动追加「（导入）」后缀并递增序号；
- 组件：来源 `id` / `tempId` 一律忽略并重建，`z` 按数组下标重排，`option`（含编组 `groupId`）与 `dataConfig` 原样透传；组件上限 128，逐项静态校验同 §3.8；
- **数据集存在性不做校验**（跨环境数据集需单独迁移，缺失时前端渲染字段映射占位而不是阻断导入）；
- 校验失败 → `A0100`（`version` 非 `"1"`、`screen.name` 缺失、宽高越界、组件字段非法、超过上限等）。
- **自定义脚本审计提示（P1-6，风险 #7）**：导入载荷含 `customScript` 动作或事件管线 `conditionScript` 时，响应 `data` 另带 `warnings: string[]`（点明脚本处数，前端须显著展示，且导入前应先确认）；同时落审计 `screen.importWithScript`（含操作者、新屏 id/名称、脚本处数，不记脚本原文）。复制大屏（#46）同理：副本含脚本时详情响应带 `warnings` 并落审计 `screen.copyWithScript`。

响应（201）：

```json
{
  "code": "00000",
  "message": "ok",
  "data": { "id": 23, "name": "门店经营看板" },
  "traceId": "..."
}
```

### 3.13 设计模板

模板 = 可复用的整屏快照：画布属性 + 组件数组（与 §3.11 导出载荷同构）。
`widgets` 后端透传不解析类型枚举（同 §5.1 option 透传约定），上限 128 组件、单组件 256KB。

`GET /api/templates` 列表项（含 `widgetCount`，不含 `widgets`）：

```json
{
  "id": 1, "name": "深色销售驾驶舱", "category": "销售",
  "width": 1920, "height": 1080, "bgColor": "#0b1a33", "bgImage": "",
  "thumb": "/api/files/template/8f2c9e1a-....png",
  "fitMode": "scale", "theme": "dark", "refreshInterval": 0, "remark": "",
  "widgetCount": 8, "creatorId": 1,
  "createdAt": "...", "updatedAt": "..."
}
```

`GET /api/templates/{id}` 详情：列表项 + `widgets`（§5.1 组件载荷数组，按 `z` 升序）。

`POST /api/templates` 新建空白模板：`{ "name", "category", "width", "height", "bgColor", "bgImage", "fitMode", "theme", "refreshInterval", "remark", "widgets": [] }`（`widgets` 可选，缺省空数组）。

`PUT /api/templates/{id}` 修改：同上全字段可选（补丁语义）；`widgets` 提供即整体替换。

`DELETE /api/templates/{id}` 删除：模板不存在 → `B0522`。

`POST /api/templates/from-screen/{screenId}`（#62）从大屏另存为模板：

```json
{ "name": "销售驾驶舱模板", "category": "销售", "remark": "" }
```

行为：复制来源大屏的画布属性 + 全量组件快照（含 `option`/`dataConfig` 原样透传，来源组件 `id` 忽略）；大屏不存在 → `B0520`；模板名重复 → `A0100`。

`POST /api/templates/{id}/create-screen`（#63）用模板新建大屏：

```json
{ "name": "销售大屏 01" }
```

行为：新 `code`、`owner` = 当前用户、`status = draft`；组件 `id` 重建、`z` 按数组下标重排（同 §3.12 导入语义）；数据集存在性不校验（缺失时前端渲染占位）；模板不存在 → `B0522`。响应（201）：`{ "id": 23, "name": "销售大屏 01" }`。

`POST /api/templates/{id}/thumb`（#64，`multipart/form-data`，字段名 `file`）：约束同 #53（≤5MB、魔数校验、UUID 落盘至 `data/uploads/template/`、换图删旧图）；`GET /api/files/template/{name}`（#65，免鉴权）：`UUID.(png|jpg|jpeg|gif|webp)` 白名单 + `Cache-Control: public, max-age=86400`。

### 3.14 组合组件

组合 = 可复用的多组件片段：相对坐标组件数组（以包围盒左上为原点，拖入画布时整体偏移落点）。
`widgets` 后端透传不解析，上限 64 组件、单组件 256KB。

`GET /api/composites` 列表项（含 `widgetCount`，不含 `widgets`）：

```json
{
  "id": 1, "name": "KPI 三联卡", "category": "指标",
  "width": 900, "height": 200,
  "thumb": "/api/files/composite/8f2c9e1a-....png", "remark": "",
  "widgetCount": 3, "creatorId": 1,
  "createdAt": "...", "updatedAt": "..."
}
```

其中 `width`/`height` 为包围盒尺寸（相对坐标最大值）。

`GET /api/composites/{id}` 详情：列表项 + `widgets`（相对坐标组件载荷数组，`x/y` 已归一化为包围盒左上原点）。

`POST /api/composites` 新建：`{ "name", "category", "remark", "widgets": [...] }`（`widgets` 为绝对或相对坐标均可，后端归一化存储）。

`PUT /api/composites/{id}` 修改：`name`/`category`/`remark` 可选；`widgets` 提供即整体替换并重新归一化。

`DELETE /api/composites/{id}` 删除：组合不存在 → `B0523`。

`POST /api/composites/from-widgets`（#71）从组件数组另存（设计器多选另存）：

```json
{
  "name": "KPI 三联卡", "category": "指标", "remark": "",
  "widgets": [ { "type": "stat", "name": "销售额", "x": 40, "y": 100, "w": 280, "h": 120, "z": 1, "locked": false, "hidden": false, "option": {}, "dataConfig": {} } ]
}
```

行为：`minX/minY` 置零得相对坐标，`width/height` 取包围盒；空数组 → `A0100`；组件名重复 → `A0100`。

`POST /api/composites/{id}/thumb`（#72）与 `GET /api/files/composite/{name}`（#73）：约束同 §3.13，落盘 `data/uploads/composite/`。

### 3.15 资源管理

资源 = 上传到服务端本地磁盘的图片 / 视频 / 音频文件，UUID 落盘 `data/uploads/asset/`，上传成功即可通过免鉴权 URL 直接访问（`<img>` / `<video>` 标签直连）。
`kind` 由**魔数检测**判定（不信扩展名）：`image`（png/jpg/jpeg/gif/webp）、`video`（mp4/webm）、`audio`（mp3/wav/ogg）；大小上限可配置（`resource.maxImageMB` 默认 10、`resource.maxMediaMB` 默认 200，`BI_RESOURCE_*` 环境变量可覆盖）。

`GET /api/assets?page=1&pageSize=20&keyword=logo&kind=image` 列表项：

```json
{
  "id": 1, "name": "logo", "fileName": "8f2c9e1a-7b3d-4c2e-9f01-2a6b8c4d5e7f.png",
  "kind": "image", "mimeType": "image/png", "size": 20480,
  "url": "/api/files/asset/8f2c9e1a-7b3d-4c2e-9f01-2a6b8c4d5e7f.png",
  "creatorId": 1, "createdAt": "...", "updatedAt": "..."
}
```

`POST /api/assets`（#75，`multipart/form-data`，字段名 `file`，可选字段 `name` 覆盖显示名，缺省取原始文件名去扩展名）：魔数不支持 / 超出大小上限 / 空文件 → `A0100`；成功 `201` 返回 `AssetItem`。

`PUT /api/assets/{id}`（#76）重命名：`{ "name": "新名称" }`；资源不存在 → `B0524`。

`DELETE /api/assets/{id}`（#77）：软删记录并尽力回收磁盘文件（设计器已引用的 URL 失效由使用者自行评估）；资源不存在 → `B0524`。

`GET /api/files/asset/{name}`（#78，免鉴权）：`UUID.(png|jpg|jpeg|gif|webp|mp4|webm|mp3|wav|ogg)` 文件名白名单 + 目录封闭校验防穿越 + `Cache-Control: public, max-age=86400`。

### 3.16 公告管理

公告 = 面向大屏投放页的滚动通知条：管理端发布后，投放页以 30s 轮询 #84 拉取当前生效公告，以悬浮滚动条展示（发布 / 修改 / 停用均自动生效，无需刷新大屏）。
`scope` 决定展示范围：`all`（全部大屏）或 `specified`（仅 `screenIds` 列表内的大屏）；`position` 为 `top` / `bottom`；`startAt` / `endAt` 生效时间窗均可空（空 = 长期生效）；`status` 启用态才参与投放。

`GET /api/announcements?page=1&pageSize=20&keyword=&status=1` 列表项：

```json
{
  "id": 1, "title": "系统维护通知", "content": "平台将于今晚 22:00 进行例行维护",
  "scope": "specified", "screenIds": [1, 5],
  "bgColor": "#12325E", "textColor": "#E6EDF7", "fontSize": 14, "speed": 20, "position": "top",
  "startAt": "2026-09-04T00:00:00Z", "endAt": null, "status": 1,
  "creatorId": 1, "createdAt": "...", "updatedAt": "..."
}
```

`POST /api/announcements`（#80）/ `PUT /api/announcements/{id}`（#81）请求体：

```json
{
  "title": "系统维护通知", "content": "平台将于今晚 22:00 进行例行维护",
  "scope": "specified", "screenIds": [1, 5],
  "bgColor": "#12325E", "textColor": "#E6EDF7", "fontSize": 14, "speed": 20, "position": "top",
  "startAt": null, "endAt": null
}
```

校验：`title` ≤128 字符；`content` 非空 ≤1000 字符；`speed` 为 5~120（滚动一圈秒数）；`fontSize` 为 10~32；`scope=specified` 时 `screenIds` 必须为非空正整数数组；公告不存在 → `B0525`。

`PUT /api/announcements/{id}/status`（#82）：`{ "status": 0 }`；`DELETE`（#83）：软删。

`GET /api/announcements/active?screenId=5`（#84，登录即可）：返回该大屏当前应展示的公告（`status=1` 且在时间窗内、`scope=all` 或 `screenIds` 包含该大屏），按 `sort` 升序：

```json
{ "items": [ { "id": 1, "content": "...", "bgColor": "#12325E", "textColor": "#E6EDF7", "fontSize": 14, "speed": 20, "position": "top" } ] }
```

### 3.17 字典管理

字典 = 类型（`sys_dict_type`）+ 数据项（`sys_dict_data`）两级：类型是一组业务枚举的分组（如 `sys_gender`），
数据项是组内的键值对（`value` → `label`）。数据项冗余存储类型编码 `dictType`，业务方凭 `type + value` 直取展示文案，无需 JOIN。
**类型 `code` 创建后不可修改**（§3.1 #92 的请求体不含 code），保证数据项不会悬空。

`GET /api/dicts/types?page=1&pageSize=20&keyword=&status=1`（#90）列表项：

```json
{ "id": 1, "name": "性别", "code": "sys_gender", "remark": "人员性别枚举",
  "status": 1, "createdAt": "...", "updatedAt": "..." }
```

`POST /api/dicts/types`（#91）请求体：`{ "name": "性别", "code": "sys_gender", "remark": "", "status": 1 }`。
校验：`name` 必填 ≤64；`code` 必填 ≤64、字母开头且仅字母/数字/下划线；code 重复 → `B0532`。

`PUT /api/dicts/types/{id}`（#92）：`{ "name": "...", "remark": "...", "status": 1 }`（不含 code）；不存在 → `B0526`。

`DELETE /api/dicts/types/{id}`（#93）：软删类型并在同一事务内级联软删其全部数据项；不存在 → `B0526`。

`GET /api/dicts/data?type=sys_gender`（#94，`system:dict:list`）返回该类型全部数据项（含禁用，按 `sort` 升序）：

```json
{ "items": [ { "id": 1, "dictType": "sys_gender", "label": "男", "value": "male",
  "sort": 1, "remark": "", "status": 1, "createdAt": "...", "updatedAt": "..." } ] }
```

类型不存在 → `B0526`。

`POST /api/dicts/data`（#95）请求体：`{ "dictType": "sys_gender", "label": "男", "value": "male", "sort": 1, "remark": "", "status": 1 }`。
校验：`label` / `value` 必填 ≤64；`dictType` 必须已存在（`B0526`）；同类型内 `value` 唯一（`B0533`）。

`PUT /api/dicts/data/{id}`（#96）：同 #95 但不含 `dictType`（数据项不可换类型）；不存在 → `B0527`，value 撞唯一 → `B0533`。

`DELETE /api/dicts/data/{id}`（#97）：软删；不存在 → `B0527`。

`GET /api/dicts/data/options?type=sys_gender`（#98，登录即可）：返回该类型**启用中**数据项的 `label/value`，供任意业务下拉消费；类型不存在或无数据返回空数组（不报错）。

```json
{ "items": [ { "label": "男", "value": "male" } ] }
```

### 3.18 部门管理

部门为单表树（`sys_dept`，`parentId=0` 为根）；用户经 `sys_user.dept_id` 归属部门（§3.2），
同一父部门下 `name` 不可重名。删除双层校验：存在子部门 → `B0529`；部门下仍有用户 → `B0530`。

`GET /api/depts/tree`（#85，含禁用节点，管理视图）节点结构：

```json
{ "id": 1, "parentId": 0, "name": "总公司", "leader": "", "phone": "", "email": "",
  "sort": 1, "status": 1, "createdAt": "...", "updatedAt": "...", "children": [] }
```

`POST /api/depts`（#86）请求体：`{ "parentId": 1, "name": "技术部", "leader": "张三", "phone": "", "email": "", "sort": 10, "status": 1 }`。
校验：`name` 必填 ≤64 且同级唯一（`A0100`）；`parentId≠0` 时父部门必须存在（`B0528`）。

`PUT /api/depts/{id}`（#87）：请求体同 #86。`parentId` 不可指向自身或其后代节点（`B0531`）；部门不存在 → `B0528`。

`DELETE /api/depts/{id}`（#88）：软删；有子部门 → `B0529`，部门下仍有用户 → `B0530`。

`GET /api/depts/options`（#89，登录即可）：仅启用部门的扁平列表，`pathName` 为自根而来的全路径名（如 `总公司 / 技术部`），供用户表单与筛选下拉使用：

```json
{ "items": [ { "id": 2, "parentId": 1, "name": "技术部", "pathName": "总公司 / 技术部" } ] }
```

---

### 3.19 投放令牌与匿名投放通道（免登录）

大屏「投放」链接（`${origin}/screen/{codeOrId}/view?token={publishToken}`）面向**没有账号的终端观众**（电视墙、外部大屏）。该通道下前端不携带 JWT，服务端一律以「大屏状态 + 投放令牌」两项自证，失败口径：

| 场景 | HTTP | code |
| --- | --- | --- |
| 大屏不存在（`code` 与数字 ID 均未命中） | 404 | `B0520` |
| 大屏非 `published`（未发布 / 已下线 / 回草稿） | 403 | `B0521` |
| 大屏已发布但 `token` 缺失或不匹配 | 403 | `B0541` |
| 请求取数的数据集未被该大屏引用 | 403 | `B0542` |
| 投放取数目标超出该屏引用范围（script `db.query` 未引用数据源 / http 私网目标） | 403 | `B0544`（逐项降级） |

`GET /api/publish/screens/{codeOrId}/view?token=<publishToken>`（#99）

- 响应体与 `GET /api/screens/{id}/view`（#52）**逐字段一致**（`id/name/width/height/bgColor/bgImage/fitMode/theme/refreshInterval/widgets`）；差别仅在鉴权方式：本端点不解析 `Authorization`，状态为 `published` 且令牌匹配即返回；
- 令牌缺失或不匹配一律 `B0541`，且不返回任何大屏字段；
- 不需要 `bi:screen:view` 权限点——终端观众不持有任何 BI 权限。

`POST /api/publish/screens/{codeOrId}/query/batch`（#100）

```json
{ "token": "<publishToken>", "queries": [ { "key": "12?{\"year\":\"2026\"}", "datasetId": 12, "params": { "year": "2026" }, "limit": 100 } ] }
```

- 请求体 = #40 `BatchReq` 全字段 + 顶层 `token`（`key/datasetId/params/limit/orderBy/orderDir` 语义完全一致）；
- **逐项校验 `datasetId ∈ 该大屏组件实际引用的数据集集合`**；越界项不执行查询，该项结果降级为 `{ "error": { "code": "B0542", "message": "请求的数据集未被该大屏引用" } }`，沿用 §4.3 的逐项降级语义（单个组件失败不影响同屏其它组件）；
- 引用集合判定口径：该大屏全部组件中 `dataConfig.kind == "dataset"` 且携带 `datasetId` 的取值并集（含 `hidden=true` 组件与 `type="dataset"` 的非可视组件）；`datasetWidgetId` 间接引用由其指向的 `dataset` 组件本身贡献 `datasetId`；
- 响应结构与 #40 一致：`{ "results": { "<key>": <QueryResult | { error }> } }`；上限沿用 #40（`queries` 长度 1..200，超出 `A0100`）。
- **投放上下文目标收紧（P1-4，决策 D6=A+B，风险 #5）**：引用白名单不止于 `datasetId` 本身，数据集的**下游目标**同样受限，存量已发布屏立即生效、无需重新发布：
  - `script` 数据集的 `db.query(dsId, ...)`：`dsId` 必须落在「该屏引用数据集所属数据源」集合内（隐藏 `dataset` 组件引用同样贡献），否则该项降级为错误（消息含「未被该大屏引用」）；脚本 `http.get/post` 目标禁止私网/回环/链路本地等非公网地址；
  - `http` 数据集：目标限于数据集声明 URL（参数值 URL 编码替换、重定向限同源且最多 5 跳），且解析后地址禁止私网/回环/链路本地/组播/保留段（DNS 解析后校验、拨号到已校验 IP 防重绑定），越界该项降级为 `B0544`；
  - 响应体上限 5 MiB、单次超时 10s（script 仍受脚本 5s 熔断）；投放取数不读写结果缓存，避免登录态结果串入；
  - 登录态（设计器/预览，持有 `bi:dataset:query`）不适用本收紧，仅 http 响应体上限放宽为 10 MiB；只读访客（viewer）经 #40 受限取数时同投放口径收紧。

`GET /api/publish/screens/{codeOrId}/announcements?token=<publishToken>`（#101）

- 语义与 #84 完全一致（时间窗 + 定向到该屏），响应 `{ "items": [ ActiveAnnouncementItem ] }`；令牌与状态校验同 #99。

补充约定：

- 该通道**只读**：不提供任何写入、上传、设计、状态变更端点；
- 背景图与资源文件继续走 #54/#65/#73/#78 等免鉴权静态端点，无需令牌；地图与天地图
  （`/api/map/tianditu/config`、`/api/map/geojson/{adcode}`）**免登录鉴权**，投放页直接复用——
  但它们**不在 License 白名单内**，未授权环境下会被授权门禁以 `B0520` 拦截（见 §3.22.3）；
- License 门禁白名单必须包含 `/api/publish/`，否则未授权环境（`B0520`）连投放页都打不开；
- 令牌以 URL query 形态分发，属「可分享凭据」：请勿在公开渠道泄漏；泄漏后经重置/撤销端点
  （#108/#109）立即失效旧链接（见 §3.7）；令牌永不过期（决策 D4），靠定期盘点已发布大屏清单治理。

---

### 3.20 工作台（dashboard）

`GET /api/dashboard`（权限码 `dashboard`，见 §1.4.1）—— 由框架内置 `rbac` 模块聚合，
**一次请求取齐框架统计 + 全部业务模块贡献**（BI 前端不再分别调用 `/screens`、`/datasets`、`/datasources` 拼首页）。

响应 `data`（**框架字段与业务贡献的并集；任一键都可能缺席**）：

```json
{
  "stats": {
    "users": 3, "roles": 3, "audit": 128, "loginToday": 5,
    "screens": 1, "publishedScreens": 1,
    "datasources": 2, "datasets": 5, "templates": 3, "assets": 0, "announcements": 0
  },
  "recentAudit": [
    { "id": 128, "username": "admin", "action": "login", "detail": "登录成功",
      "ip": "127.0.0.1", "createdAt": "2026-08-28T02:11:00Z", "updatedAt": "2026-08-28T02:11:00Z" }
  ],
  "recentScreens": [
    { "id": 1, "name": "销售数据总览（演示）", "code": "demo-overview",
      "status": "published", "updatedAt": "2026-08-28T02:00:00Z" }
  ],
  "datasourceHealth": [
    { "id": 1, "name": "本地演示库", "type": "sqlite", "status": 1 }
  ]
}
```

| 字段 | 来源 | 说明 |
| --- | --- | --- |
| `stats.users` / `roles` / `audit` / `loginToday` | 框架 | 用户数 / 角色数 / 审计条数 / 今日登录次数 |
| `stats.screens` / `publishedScreens` | screen 模块 | 大屏总数 / 已发布大屏数 |
| `stats.datasources` / `datasets` | data 模块 | 数据源数 / 数据集数 |
| `stats.templates` | template 模块 | 模板数 |
| `stats.assets` | asset 模块 | 素材数 |
| `stats.announcements` | announcement 模块 | 公告数 |
| `recentAudit` | 框架 | 最近动态，**固定 8 条**，审计精简视图（同 §3.21 列表项） |
| `recentScreens` | screen 模块 | 近期大屏，最多 8 条；含 `code` 供直达设计器/投放 |
| `datasourceHealth` | data 模块 | 数据源健康列表，最多 8 条（`id` / `name` / `type` / `status`） |

合并规则（`backend/pkg/adminserver/dashboard/contract.go` 的 `Apply`）：**框架字段优先**——业务贡献
不得覆盖 `stats` 中已存在的键与 `data` 顶层已存在的键，多模块之间先到先得。

> **缺席语义（消费方必须遵守）**：某模块未注册、或其统计失败时，**对应键整体不存在**，
> 前端按「—」展示，不得当成 `0`；`recentAudit` 恒为数组（可能为空），
> `recentScreens` / `datasourceHealth` 可能字段缺失或为空数组，按空数组兜底。

### 3.21 审计日志（audit）

`GET /api/audit?page=1&pageSize=20&action=login&keyword=admin`（权限码 `system:audit:list`）

- 分页参数同 §1.1；过滤参数：`action`（动作编码**精确匹配**）、`keyword`（对**操作账号 / 详情**模糊匹配）；
- 响应 `data` = 标准 `PageResult`（§1.1），列表按 `id` 倒序；列表项 `AuditEntryView`：

```json
{
  "id": 128, "username": "admin", "action": "login", "detail": "登录成功", "ip": "127.0.0.1",
  "createdAt": "2026-08-28T02:11:00Z", "updatedAt": "2026-08-28T02:11:00Z"
}
```

动作编码以框架常量（`backend/pkg/adminserver/service/common.go` 的 `Act*`）为准：
`login`、`login.failed`、`logout`、`password.change`、`profile.update`、`setting.update`、
`setup.init`、`license.import`、`license.publicKeyUpdate`、
`user.create` / `user.update` / `user.delete` / `user.status` / `user.resetPwd` / `user.assignRole`、
`role.create` / `role.update` / `role.delete` / `role.grant`、
`permission.create` / `permission.update` / `permission.delete`。

> ⚠ **已知缺口**：除授权导入/换钥（`license.import` / `license.publicKeyUpdate`，详情含 licenseId/版本/配额/到期/指纹摘要，不含原文）
> 与投放令牌重置/撤销（`screen.publishTokenReset` / `screen.publishTokenRevoke`，详情含大屏 id/名称/code，不含令牌明文）外，
> BI 其余业务域（数据源 / 数据集 / 大屏 / 模板 / 组合 / 资源 / 公告 / 部门 / 字典）的写操作**当前不落审计**。
> 前端动作中文名映射在 `bi/web/src/i18n/locales/*/dashboard.json` 的 `auditAction.*`
> （未收录的 `action` 直接显示原串）。

### 3.22 授权管理（License）与授权门禁

#### 3.22.1 授权管理接口

读取只需登录；**导入授权与更新公钥须 `system:platform:update` 权限码**（种子仅授 admin）。全部在授权门禁白名单内（无有效授权时持码账号必须能导入授权自救）：
`bi/server/internal/transport/http/routes_platform.go`，实现见 `service/license.go`。

| 方法 | 路径 | 请求 | 响应 data |
| --- | --- | --- | --- |
| GET | `/api/license` | — | `LicenseStatus`（见下） |
| POST | `/api/license/import`（`system:platform:update`） | `{ "token": "<授权文件原文>" }` | `LicenseStatus`（导入成功后立即生效，缓存失效） |
| GET | `/api/license/fingerprint` | — | `{ "fingerprint": "<32 位 hex>" }` |
| GET | `/api/license/public-key` | — | `{ "publicKey": "<主公钥 base64>", "publicKeys": ["<附加公钥 base64>"], "keyFingerprint": "<主指纹>", "keyFingerprints": ["<全部指纹>"], "keyExists": true }` |
| PUT | `/api/license/public-key`（`system:platform:update`） | `{ "publicKey": "<base64 Ed25519 32 字节>", "publicKeys": ["<附加公钥>"] }`（`publicKeys` 省略=保留现有附加清单，空数组=清空） | `{ "message": "公钥已更新" }` |
| PUT | `/api/license/revoked`（`system:platform:update`） | `{ "licenseIds": ["<licenseId>"] }`（本地吊销清单全量更新，落审计） | `{ "message": "吊销清单已更新" }` |

`LicenseStatus`（`GET /api/license`；验签失败/过期/系统不匹配时 `valid=false` + `message` 说明原因，仍返回 200）：

```json
{
  "valid": true, "edition": "enterprise", "editionName": "企业版",
  "licenseId": "LIC-2026-0001", "licensee": "某某公司",
  "issuedAt": "2026-08-01T00:00:00Z", "expiresAt": "2027-08-01T00:00:00Z", "expired": false,
  "quotas": { "screen": 20, "template": -1 }, "features": ["export"],
  "fingerprint": "3f2a...", "fingerprintMode": "grace", "fingerprintMatched": true,
  "licenseFingerprints": ["3f2a..."],
  "publicKey": "MCow...", "keyFingerprint": "a1b2c3d4",
  "keyExists": true, "token": "<授权文件原文>",
  "message": "授权有效，企业版 | LIC-2026-0001"
}
```

- `quotas` 为**生效配额**（配额键 → 上限，`-1` 表示无限）：验签后按签发语义合并注册文件版本预设——
  载荷 `quotas` 为逐键覆盖值、**缺失键跟随版本预设而非不限**（默认表单签发的专业版生效配额即专业版预设）；
  覆盖值 `0` 或小于 `-1` 非法（与签发端一致，导入即拒绝）；版本不在注册文件中同样拒绝导入；
  载荷中的未知配额键不授予额度、不出现在生效配额中。
  回滚开关 `license.quotaShadow=true`（环境变量 `BI_LICENSE_QUOTA_SHADOW`）时恢复旧行为：
  `quotas` 为载荷原样、缺失键不限，仅记录合并差异日志（存量撞限应急，勿长期开启）；
- `features` 为**生效功能键**：载荷显式清单全量生效，为空时跟随版本预设（签发表单预设模式）；
  未知功能键丢弃不授权；判定点与仅展示键见 §3.22.2；
- `fingerprint` 机器指纹 = `SHA-256(MAC | hostname)` 前 16 字节（32 位 hex），**签发授权前需提供给签发端**。
  MAC 选取口径：非回环、已启用网卡中优先物理网卡（过滤 docker/veth/virbr/vmnet/vboxnet/tun/tap 等虚拟网卡名），
  多候选时按 MAC 字符串排序取首个，保证枚举顺序变化不改变指纹；无启用网卡时回落全部非回环网卡；
- **机器指纹校验（决策 D1：宽限期告警后强制）**：验签后比对载荷 `fingerprints` 与本机 `fingerprint`
  （大小写不敏感）。`fingerprintMode` 为当前模式，`fingerprintMatched` 为是否命中，
  `licenseFingerprints` 为授权绑定的指纹清单（未绑定时省略），不匹配/未绑定时另有
  `fingerprintWarning` 说明原因（含本机指纹与绑定个数，状态页明示）：
  - **宽限模式（默认）** `license.fingerprintEnforce=false`：不匹配或载荷 `fingerprints` 为空
    只告警（`fingerprintWarning` + 服务端 warn 日志），授权照常有效——存量无指纹/指纹漂移授权
    在此期间收集本机指纹重签；
  - **强制模式** `license.fingerprintEnforce=true`（环境变量 `BI_LICENSE_FINGERPRINT_ENFORCE`）：
    不匹配或为空一律 `valid=false`（非白名单接口 403 `B0520`），导入时预检拒绝且不落库。
    载荷无「永久不绑机」标记字段（空 `fingerprints` 与未绑定不可区分），故强制模式下
    不绑机授权无法表达，须为每台机器签发带指纹授权；切强制前先在宽限模式核对
    `fingerprintMatched=true` 再切换，回滚 = 关开关重启，不回退代码；
- 授权文件格式：`KAMA-LICENSE-V2`（新签发，域分离签名 + 载荷尾部 `kid`/`seq`）与
  存量 `KAMA-LICENSE-V1` 均可导入验签；解析拒绝超大文本/载荷、重复键与未知字段；
- `token` 为库中授权文件原文（用于备份/迁移；不是私钥，泄漏风险限于该授权本身）；
- `publicKey` 优先取 `sys_setting` 的 `license.publicKey`，缺省回落到 `config.yaml` 的 `license.publicKey` 内嵌默认值；
- **多公钥轮换重叠期（P3-2）**：附加公钥清单存 `sys_setting` 的 `license.publicKeys`
  （JSON 数组；缺省回落 `config.yaml` 的 `license.publicKeys`），与主公钥一起逐把验签
  （V2 按载荷 `kid` 选钥、V1 逐把尝试）。签发端轮换后：新公钥设为主公钥、归档旧公钥
  登记进附加清单，旧钥授权（V1 与旧钥 V2）继续可验。`PUT /api/license/public-key`
  替换主公钥时**旧主公钥自动保留进附加清单**（防换钥即断旧授权）；彻底移除某把旧钥：
  以同一主公钥再次提交并传不含它的 `publicKeys`。状态另回 `kid`/`seq`（当前授权 V2 元数据）、
  `additionalPublicKeys`、`keyFingerprints`、`matchedKeyFingerprint`（实际命中钥）；
- `PUT /api/license/public-key` 对主/附加公钥逐把做 base64 + 32 字节长度校验，非法 → `B0100`（含可读原因）；
- **防降级/防重放（决策 D2=A+C）**：导入与状态构建记录已见最高 `seq` 与
  `licenseId`/签发时间/原文哈希（`license.seen`）；更旧 `seq`、已见 V2 后重放 V1、
  同 `seq` 不同内容、V1 签发时间更早的授权一律拒绝导入（`B0100`）且状态 `valid=false`；
  同 `seq` 同原文幂等重导入允许。升级首启以库中现授权播种高水位；
- **时钟高水位**：记录见过的最大时间（`license.clockHighWater`），过期判断用
  `max(now, 高水位)`，回拨时钟不延长有效期；状态回 `clockHighWater`；
- **本地吊销清单**：`license.revokedLicenseIds`（经 `PUT /api/license/revoked` 全量维护，
  落审计 `license.revokedList`）内的授权拒绝导入、状态 `valid=false` + `revoked=true`。
  **离线真吊销做不到**：未下发清单的机器上已分发文件到期前仍可验签，靠签发端短周期
  （默认 90 天）封顶风险窗口，清单靠运维/更新通道下发后生效；
- 导入失败（验签失败 / 已过期 / 已吊销 / 降级重放 / 目标系统不匹配 / 公钥缺失 / 强制模式下指纹不匹配或未绑定）→ `B0100`，`message` 直接说明原因；
  授权目标系统由 `license-registry.json` 的 `system` 字段与本机比对，载荷省略 `system` 视为通用授权。

#### 3.22.2 配额门禁（创建类接口）

框架 `quota.Middleware` 挂在 `/api` 组上（早于鉴权中间件），按 `license-registry.json` 的
`quotaResources` 拦截 **POST / PUT** 创建类请求（含复制 / 导入 / 从模板派生等旁路）：

- 当前数量 ≥ 生效上限（合并口径见 §3.22.1）→ `B0540`（403），不执行业务逻辑；
- 上限为 `-1`（无限）→ 放行；未登记的配额键 → 拒绝（fail-closed）；
- 计数函数由 `bi/server/internal/modules/platform.go` 的 `quotaCounters` 装配
  （`screen` / `template` / `composite` / `datasource` / `dataset` / `announcement` / `member`，共 7 键）；
- 各版本的默认配额与拦截规则见 `bi/server/internal/static/license-registry.json`
  （`editions` 的 `quotas` + `quotaResources` 的 12 条 `pathPattern`，本系统 `system="bi"`）；
- **故障策略 = fail-closed（默认拒绝）**：BI 使用 `quota.MiddlewareWithOptions`——注册表缺失、
  计数函数未注册、计数失败或 checker 缺失时**拒绝创建**（`B0100`）。应急开关
  `license.quotaDegraded=true`（环境变量 `BI_LICENSE_QUOTA_DEGRADED`）显式开启时才 degraded 放行，
  并写告警日志、返回响应头 `X-Admin-Quota-Status: degraded`（可被监控采集，不要当作「配额已校验」），
  恢复后应立即关闭；白名单路径（§3.22.3）跳过配额门禁，登录/导入授权不被计数故障锁死；
- **并发不超限**：命中规则的请求在「计数 → 判定 → 创建」全程串行化（进程内互斥），
  并发创建恰好停在上限；多实例部署需另以数据库锁兜底；
- **未登录不泄露配额**：门禁虽在鉴权前挂载，未登录或令牌无效时跳过计数，
  只回鉴权错误（未登录 `401`、令牌无效 `A0211`），响应不含配额上限/用量/`B0540`；
- 列表展示侧的裁剪见 §1.1（`ClipPage` 与可选字段 `quotaLimit`）。

剩余配额与功能键由业务判定点执行（生效口径：功能键显式清单全量生效、为空跟随版本预设；
`license.quotaShadow=true` 时整体放行回滚）。超限 → `B0540`，功能未包含 → `B0543`：

| 键 | 判定点 |
| --- | --- |
| `assetStorageMB` | 素材上传：现有素材总字节 + 本次上传 > 上限拒绝（计数失败同样拒绝） |
| `widgetsPerScreen` | 组件全量保存 / 单个新增 / 大屏导入 / 复制 / 模板新建·另存：保存后组件数 > 上限拒绝 |
| `minRefreshSec` | 大屏·模板创建更新、导入、复制、组件 `dataConfig.refreshInterval`：正数 < 下限拒绝（0=不刷新放行） |
| `script_engine` | script 数据集创建·更新·分析·执行、脚本在线调试 |
| `http_datasource` | http 数据源创建·更新、http 数据集创建·更新·分析·执行 |
| `screen_export` / `screen_import` | 大屏导出 / 导入接口 |
| `watermark_free` / `custom_branding` / `open_api` | **仅展示，未执行**（无水印渲染、品牌设置走框架通用接口、开放 API 无独立面；注册文件 label 已标注） |

免登录投放通道（白名单）不执行功能判定：已发布大屏的取数不因版本功能被掐断；
判定只约束登录后的创建、配置与执行入口。

#### 3.22.3 授权门禁（License Guard）与白名单

`bi/server/internal/transport/http/middleware/license.go` 的门禁对**全部 `/api` 路由**生效
（含框架内置路由，因为挂在框架的 `/api` 组上）：

- 无有效授权（未导入 / 验签失败 / 过期超宽限）时，**非白名单**请求一律返回 **403 `B0520`**
  （message：`未激活授权，请先在系统设置中导入授权文件`，过期超宽限时为续期引导文案，
  见 §1.3 同码不同义说明）；
- **过期宽限（决策 D8=C）**：`license.expiryGraceDays` 默认 30 天（环境变量
  `BI_LICENSE_EXPIRY_GRACE_DAYS`，0=无宽限）。过期在宽限内 `valid=true` + `expired=true` +
  `gracePeriod=true`，状态回 `graceDays`/`graceRemainingDays`/`daysToExpiry`/`expiryWarning`
  并记 warn 日志，业务与投放照常；宽限后 `valid=false`，非白名单与**投放通道同步 403
  `B0520` + 续期引导**（未导入授权时投放维持白名单放行口径不变）。到期前 30 天起
  `expiryWarning` 提前提醒（状态字段 + 日志）。宽限内授权可导入，宽限后导入拒绝 `B0100`；
- 白名单按**路径前缀**匹配，当前集合（与代码逐字一致，改动需同步本节）：

| 前缀 | 放行原因 |
| --- | --- |
| `/api/auth/` | 登录、刷新、菜单、SSO（未授权时仍要能登录） |
| `/api/settings/public` | 登录页读取站点信息 |
| `/api/settings` | 设置页读取与写入（含 `/api/settings/platform`） |
| `/api/license` | 授权状态 / 导入 / 指纹 / 公钥（**未授权时唯一的自救入口**） |
| `/api/publish/` | 大屏投放免登录通道（§3.19）；授权过期超宽限后同步收紧 403（D8=C） |
| `/api/setup/` | 初始化向导四步（全新实例尚未持有授权） |
| `/api/features` | 特性开关（无授权时读不到会让开关静默回落默认值） |
| `/api/preferences` | 用户外观偏好（否则每个页面一条 403 噪音） |

- 通过门禁的请求会把生效配额挂到上下文，列表接口据此裁剪（§1.1）；白名单路径在门禁里提前返回，**不受裁剪**；
- 精确到前缀、**绝不能放开 `/api/screens/`** 之类业务前缀，否则全部写接口都会绕过门禁；
- 授权管理接口自身无权限码（登录即可），保证任何账号都能完成「导入授权」自救。

---

## 4. 取数契约

### 4.1 组件取数（单个）

`POST /api/datasets/{id}/query`

```json
{ "params": { "year": "2026" }, "limit": 500, "orderBy": "month", "orderDir": "asc" }
```

`200` → QueryResult（§4.2）

### 4.2 QueryResult（唯一结果结构）

```json
{
  "datasetId": 3,
  "columns": [
    { "name": "month", "label": "month", "dataType": "TEXT" },
    { "name": "amount", "label": "amount", "dataType": "REAL" }
  ],
  "rows": [
    { "month": "2026-01", "amount": 1200 },
    { "month": "2026-02", "amount": 1830 }
  ],
  "total": 2,
  "truncated": false,
  "elapsedMs": 18,
  "refreshedAt": "2026-08-28T02:20:00Z",
  "fromCache": false
}
```

| 字段 | 规则 |
| --- | --- |
| columns | 顺序与 SQL 选择列一致；`dataType` 为归一化类型：`STRING/NUMBER/BOOL/TIME/BYTES`，脚本数据集的复合叶值额外产生 `ARRAY`（对象为 `OBJECT`，均以 JSON 形态下发） |
| rows | 对象数组，键为列名；重复列名后端以 `c_2` 形式去重并在 columns 中同步；脚本数据集自动推断时嵌套对象已扁平化为点路径键（如 `start.count`） |
| 数值 | JSON number；超出安全整数范围的以字符串返回（前端按 `dataType` 转换） |
| 时间 | RFC3339 字符串 |
| NULL | `null`（不省略键） |
| truncated | 命中行数上限时为 `true` |

### 4.3 批量取数

> 免登录投放页改用 #100 `POST /api/publish/screens/{codeOrId}/query/batch`（§3.19）：请求/响应结构与本节 #40 完全一致，差别是携带投放令牌，且服务端会把 `datasetId` 限制在「该大屏组件实际引用的数据集」白名单内（越界项返回 `B0542` 的逐项错误）；本节 #40 仍要求登录 + `bi:dataset:query`，供设计器与预览使用。

`POST /api/datasets/query/batch`

```json
{ "queries": [ { "key": "w1", "datasetId": 3, "params": {"year":"2026"}, "limit": 200 },
               { "key": "w2", "datasetId": 4 } ] }
```

响应：`{ "results": { "w1": QueryResult, "w2": QueryResult } }`

> 单个子查询失败不影响其他：该 key 的值为 `{ "error": { "code": "B0514", "message": "..." } }`。前端按组件粒度降级为错误占位。

---

## 5. 组件数据契约

### 5.1 Widget 结构（存储 + 传输一致）

```json
{
  "id": 12, "screenId": 1, "type": "line", "name": "月度销售额",
  "x": 40, "y": 100, "w": 620, "h": 320, "z": 3,
  "locked": false, "hidden": false,
  "option": {
    "title": { "show": true, "text": "月度销售额", "color": "#e6f0ff", "fontSize": 16 },
    "style": { "colors": ["#4dd0e1", "#ffb74d"], "bgColor": "transparent", "borderRadius": 4, "opacity": 1 },
    "chart": { "smooth": true, "showLegend": true, "showGrid": true, "stack": false, "yUnit": "万元" }
  },
  "dataConfig": {
    "kind": "dataset",
    "datasetId": 3,
    "params": { "year": "2026" },
    "mapping": { "xField": "month", "valueFields": ["amount"], "seriesField": "" },
    "refreshInterval": 60
  }
}
```

| 字段 | 说明 |
| --- | --- |
| type | 组件类型，见 DOC-01 §4.7；后端仅做非空与长度校验，不校验类型枚举（便于前端新增组件免改后端） |
| x/y/w/h | 整数，基于设计分辨率的逻辑像素；`w,h ≥ 20` |
| z | 整数层级，越大越靠上；前端保存时重排为连续序列 |
| option | 任意 JSON 对象（≤ 256KB），后端透传存取 |
| dataConfig.kind | `static` / `dataset`；缺省 `static` |
| dataConfig.value | `kind=static` 时的数据载荷（结构由各组件 `defaults.ts` 定义） |

### 5.2 静态数据载荷示例

```json
// line / bar
{ "kind": "static", "value": { "categories": ["1月","2月","3月"], "series": [{"name":"销售额","data":[120,200,150]}] } }
// pie / ranking
{ "kind": "static", "value": { "items": [{"name":"A","value":40},{"name":"B","value":28}] } }
// stat
{ "kind": "static", "value": { "label": "总销售额", "value": 20250, "unit": "元", "compare": 12.5 } }
// stat-card（复合趋势指标卡：含 Sparkline 趋势数据）
{ "kind": "static", "value": { "label": "今日门诊接诊量", "value": 12840, "unit": "人次", "compare": 8.6, "trend": [65, 80, 72, 90, 85, 110, 128] } }
// table
{ "kind": "static", "value": { "columns": [{"name":"month","label":"月份"},{"name":"amount","label":"金额"}],
                              "rows": [{"month":"1月","amount":120}] } }
// text
{ "kind": "static", "value": { "text": "销售数据中心" } }
// image
{ "kind": "static", "value": { "src": "/logo.png", "fit": "contain" } }
// border / decoration / line-decor / divider / ring-decor / base-decor（装饰族 static value 同构：styleType + color 镜像 option）
{ "kind": "static", "value": { "styleType": "radar", "color": "#4dd0e1" } }
// title-box（大屏主标题头饰：主标题 + 副标题）
{ "kind": "static", "value": { "title": "智慧城市综合态势运行中心", "subTitle": "SMART CITY OPERATION CENTER" } }
// badge-decor（科技状态徽章：文本 + 状态）
{ "kind": "static", "value": { "text": "实时监控中", "status": "online" } }
// icon（内置离线图标库，图标名见前端 widgets/impl/icon/library.ts；运行时零外网请求）
{ "kind": "static", "value": { "icon": "chart", "color": "#4dd0e1" } }
```

### 5.3 数据集结果 → 组件输入 的归一化（前端职责）

前端 `adapters/` 必须实现 `toChartData(widgetType, queryResult, mapping): WidgetValue`：

| widgetType | mapping 必需键 | 归一化产物 |
| --- | --- | --- |
| `line` / `bar` | `xField`, `valueFields[]`, 可选 `seriesField` | `{ categories, series[] }` |
| `combo`（复合图：逐系列柱/线混排，双 Y 轴） | `xField`, `valueFields[]`, 可选 `seriesField` | `{ categories, series[] }`（同 line/bar） |
| `pie` / `funnel` | `nameField`, `valueField` | `{ items[] }` |
| `ranking` | `nameField`, `valueField` | `{ items[] }`（按 value 倒序，取前 N） |
| `treemap` / `sunburst`（M60） | `nameField`, `valueField` | `{ items[] }`（单层平铺） |
| `stat` | `valueField`, 可选 `labelField`, `compareField` | `{ label, value, unit, compare }` |
| `stat-card` | `valueField`, 可选 `labelField`, `compareField`, `trendField` | `{ label, value, unit, compare, trend[] }` |
| `gauge` | `valueField` | `{ value }` |
| `radar` | `indicatorFields[]`, 可选 `seriesField` | `{ indicators[], series[] }` |
| `scatter`（M60/M61） | 类目模式 `xField` + `valueFields[]`；数值模式 `xField` + `yField`（均 NUMBER 列），可选 `seriesField` | 类目模式 `{ categories, series[] }`；数值模式 `{ xName, yName, groups[[x,y]] }`（双数值轴散点） |
| `heatmap`（M61） | `xField`, `yField`（两维类目列）, `valueField` | `{ xCats, yCats, cells[{x,y,value}] }`（稀疏矩阵，同格取均值） |
| `table` | `columns[]`（空=全部列） | `{ columns[], rows[] }` |
| 非图表（text/image/border/decoration/line-decor/time/icon） | — | 不接数据集 |

若 `mapping` 指定的列在 `columns` 中不存在：前端渲染"字段映射错误"占位并提示缺失列名，不发红色错误 toast（避免刷屏）。

---

## 6. 前端调用约定

### 6.1 API 层组织

`src/api/` 下按域拆分，模块名与后端 handler 一一对应：

```
api/http.ts          # 薄桥接：转导出 @aluka/admin-web 的 axios 单例与类型（BI 已无自有实例）
api/index.ts         # 桶出口：只导出 BI 自有业务域（datasource/dataset/screen）+ sso 适配
api/datasource.ts  api/dataset.ts   api/screen.ts   api/template.ts
api/composite.ts   api/asset.ts     api/announcement.ts
api/dept.ts        api/dict.ts      api/role.ts      api/user.ts
api/permission.ts  api/dashboard.ts api/setting.ts   api/license.ts
api/map.ts         api/sso.ts
```

约定：函数返回 `Promise<T>`，`T` 为统一响应包的 `data` 内容；业务失败抛
`ApiError { code, message, traceId, status }`（`data` 亦挂在错误对象上，供表单读取 `fieldErrors`）。

**迁移后框架接管的部分**（`@aluka/admin-web`）：

- `api/http.ts` **只做薄桥接**：`export { http, request, ApiError, NETWORK_ERROR, addAuthFreePaths } from '@aluka/admin-web'`，
  并在模块加载时登记一条免鉴权前缀 `addAuthFreePaths('/publish/screens/')`（投放通道，§3.19）；
  业务页面继续 `import ... from '@/api/http'`，实现只有框架一份；
- 认证与用户/角色/权限页面的 api 由框架前端提供（BI 侧**不再有** `api/auth.ts`；BI 的 `api/user.ts` /
  `role.ts` / `permission.ts` 仍保留，但请求的就是框架路由）；
- 统一解包在框架侧：`code !== "00000"` 抛 `ApiError`；若 `data` 同时含 `list` 与 `items` 之一，
  框架会自动补齐另一个别名（兼容 `{items}` 与 `{list}` 两种列表形状）。

### 6.2 令牌与刷新流程

实现全部在 `@aluka/admin-web`（`core/http/client.ts` / `interceptors.ts` / `refresh_queue.ts`、
`utils/storage.ts`），BI 只在 `web/src/main.tsx` 挂载前注入存储键：

```ts
setTokenStorageKey('bi.token');            // 与既有部署一致，换键会让已登录浏览器掉线
setCollapseStorageKey('bi.sidebar.collapsed');
```

1. 请求拦截器：为每个请求补 `X-Trace-Id`；`FormData` 请求删除 `Content-Type`（保留 multipart boundary）；
   命中免鉴权前缀的请求不注入 `Authorization`；有令牌时注入 `Bearer`，
   **本地预判已过期**（`expiresAt - 10s`）时先静默刷新再发出。
2. 免鉴权前缀（前端侧）：`/auth/login`、`/auth/refresh`、`/auth/providers`、`/setup/`、`/healthz`，
   外加 BI 注册的 `/publish/screens/`；`/auth/sso/` 系列除 `/logout` 外也视为免鉴权（一次性票据流程）。
3. 响应拦截器：
   - `401` / `A0200` / `A0212` → 用 `refreshToken` 调 `/api/auth/refresh`（走裸 axios 防递归），
     并发请求进入**单飞队列**等待并重放一次；无 refreshToken、刷新失败或重放后仍失败 →
     清空登录态并跳 `/login?redirect=<当前路径>`；
   - `A0210`（框架前端把它命名为 `TOKEN_INVALID`，登录失败也是此码）或 401 的不可重试分支 →
     清空登录态；**免鉴权前缀除外**（登录页自行提示，不会误清登录态）；
   - 认证类 code（`A0200` / `A0210` / `A0212`）**不弹全局 toast**，由登录页/调用方决定呈现方式；
   - 无响应（网络异常）→ 抛 `NETWORK_ERROR`「网络异常，请确认服务已启动」，不清登录态；
   - `A0300` / `A0301` → toast「没有该操作权限」并保留页面；
   - 其他非 `00000` → toast `message`；调用处可传 `silent: true` 抑制。
     （后端 `B0100` 走默认分支，只 toast 原文；框架前端预留的 `B0001` + 追踪号分支不会命中本后端。）
4. `traceId` 与响应头 `X-Request-Id` 一致（后端提取请求头 `X-Trace-Id` / `X-Request-Id`，缺失则生成 UUID）。

### 6.3 大屏取数策略

- 设计器与预览进入时，先 `GET /api/screens/{id}` 得到组件树，再对 `kind=dataset` 的组件收集 `queries` 调 `POST /api/datasets/query/batch`（同一 `datasetId + params` 只提交一次）。
- 投放页（`/screen/{codeOrId}/view`）分两条通道，由 URL 是否带 `?token=` 决定：
  - **带 `token`（免登录）**：`GET /api/publish/screens/{codeOrId}/view?token=…` 取组件树，批量取数走 `POST /api/publish/screens/{codeOrId}/query/batch`（请求体带 `token`），公告走 `/api/publish/screens/{codeOrId}/announcements?token=…`；全程不携带 `Authorization`，且组件取数被限制在该大屏引用的数据集内；
  - **不带 `token`（登录态）**：维持原链路（`GET /api/screens/{id}/view` + `POST /api/datasets/query/batch` + `/api/announcements/active`）；
    #52 只要求**登录**、不挂权限码（否则终端/只读账号打开投放页必 403），取数范围由 #39/#40 的收敛口径决定（见下一条）；
  - 两条通道共用同一套批量去抖与轮询逻辑（`useWidgetData` / `request-cache`），仅切换端点与凭据来源。
- **登录态只读访客的范围收敛**（#39 / #40）：`viewer` 一类只有 `bi:screen:view`、没有 `bi:dataset:query` 的账号，打开投放页同样要取数。为避免为此放开「可查任意数据集」，这两个端点的鉴权口径是：
  - 持有 `bi:dataset:query`（admin / operator）→ **不受限**，与既有行为完全一致；
  - 只持有 `bi:screen:view`（viewer）→ 允许请求，但服务端把可查数据集收敛为**全部已发布大屏实际引用的数据集并集**（与 §3.19 #100 的推导口径相同）；越界项不执行查询，该项降级为 `B0542`，同批其它项照常返回；
  - 范围推导异常时按**空白名单**处理（失败关闭），绝不退化成全量放行；
  - 该口径让 DOC-01 场景 C「用 `viewer` 账号打开投放页看到大屏」成立，同时不扩大任何数据面。
- 组件级 `refreshInterval > 0` 时按各自间隔轮询；`screen.refreshInterval` 作为默认值。
- 预览页 `visibilitychange` 隐藏时暂停轮询。

---

## 7. 种子数据约定（联调基线）

种子分两段执行：**框架内置模块先**（角色、框架域权限、无演示业务数据），**BI 业务模块后**
（`platform` → `basic` → `data` → `screen` → `template`，见 `modules.All` 顺序）。

| 项 | 值 |
| --- | --- |
| 账号 | `admin/Admin@123`（角色 `admin`）、`dev/Dev@123`（角色 `operator`）、`viewer/Viewer@123`（角色 `viewer`）；账号由 BI 的 `platform` 模块种子写入（`seed_biz_rbac.go`），首次部署也可由初始化向导（§2.6）创建第一个 `admin` |
| 角色（框架内置，`builtin=true`） | `admin`「超级管理员」= 全量 **87 条**（框架 25 + BI 62）；`operator`「运营人员」= 框架域 `dashboard` / `system` / `system:user` / `system:user:list` / `system:audit` / `system:audit:list` + BI 域 **49 条**（`bi` 目录及其下全部节点）+ `system:dept` / `system:dept:list` / `system:dict` / `system:dict:list`（共 59 条，**不含** `system:platform`）；`viewer`「观察者」= 框架域 `dashboard` / `system` / `system:audit` / `system:audit:list` + BI 域只读 12 条（`bi`、`bi:screen`+`list/view`、`bi:template`+`list/view`、`bi:composite`+`list/view`、`bi:asset`+`list`，共 16 条，**不含 `bi:dataset:query`**：投放页取数按 §6.3 的「已发布大屏引用的数据集」范围收敛口径放行） |
| 权限树 | 与 §1.4 完全一致（框架域 25 条 + BI 域 62 条）；框架种子先写、BI 种子补齐，授权是**纯追加**（不删除既有关联，管理员手工加过的授权不会被重启抹掉） |
| 示例数据源 | 2 个：① "本地演示库"，`type=sqlite`，`filePath=data/demo.db`（启动时若文件不存在则自动建表 `sales` / `city_points` 并写入两年示例数据）；② "内置脚本引擎"，`type=script`（系统内置 JS 引擎，**仅种子写入、不开放给 §3.5 的创建/修改接口**） |
| 示例数据集 | 5 个：挂在"本地演示库"上的 "月度销售额"（参数 `year`）、"区域销售排名"、"品类占比"、"全国城市网点分布"；挂在"内置脚本引擎"上的 "实时动态Mock指标(脚本)"（参数 `base`） |
| 示例大屏 | "销售数据总览（演示）"，`code=demo-overview`，`published`；含 8 个组件，全部为 §5.2 的 **static 载荷**（不引用数据集，保证零外部依赖开箱渲染）；投放令牌由种子用 `crypto/rand` **现场铸造**，仓库中不存在写死令牌（需要链接时经发布动作（`PUT /api/screens/{id}/status` 置 `published`）或重置端点取得令牌，列表/详情不回明文） |
| 示例模板 | "深色销售驾驶舱" / "深色运营监控" / "浅色简约看板"（3 套内置设计模板，1920×1080，静态数据开箱即用） |
| 内置字典 | `sys_gender`（男/女/未知）、`sys_yes_no`（是/否）、`bi_screen_theme`（深色/浅色） |
| 部门 | `总公司`（根）→ `技术部` / `运营部`；种子账号归属：admin→总公司、dev→技术部、viewer→运营部（仅在 `dept_id=0` 时补写，不覆盖后续人工调整） |
| 演示数据归属 | 示例数据源 / 数据集写死 `creatorId=1`（历史行为）；示例大屏 / 模板的 `ownerId` / `creatorId` 按用户名 `admin` 解析（超管由初始化向导创建时自增 ID 不保证为 1），解析不到时回落 `0` |
| 公告 | **无演示数据**：投放页公告由使用者在后台发布 |
| 幂等 | 重复启动不重复插入（按唯一键 upsert / 存在即跳过；软删残留也按 `Unscoped` 判存在，避免撞唯一索引） |

---

## 8. 联调检查清单

- [ ] 未带令牌访问 `/api/users` → 401 `A0200`
- [ ] `viewer` 令牌调 `POST /api/screens` → 403 `A0301`
- [ ] `POST /api/datasources/test` 错误口令 → 200 且 `data.success=false`（不返回 500）
- [ ] 数据集 SQL 含 `DROP` → `B0511`
- [ ] 必填参数缺失 → `B0512` 且 `data.missing = ["year"]`
- [ ] 组件全量保存后 `GET /api/screens/{id}` 组件数与顺序一致，`z` 连续
- [ ] 前端保存的新组件在响应中拿到数字 `id`，再次保存不产生重复
- [ ] 发布后 `viewer` 访问 `/api/screens/{id}/view` 成功；置 `offline` 后返回 `B0521`
- [ ] 发布响应返回非空 `publishToken`（48 位小写十六进制）；对已发布大屏重复提交 `published`，令牌保持不变
- [ ] 无痕（不带 `Authorization`）`GET /api/publish/screens/{code}/view?token=<正确令牌>` → 200，且响应与 #52 逐字段一致
- [ ] 同上去掉 `token` 或改错一位 → 403 `B0541`；把大屏置 `offline` 后 → 403 `B0521`（链接立即失效）
- [ ] `POST /api/publish/screens/{code}/query/batch`：带该屏引用的 `datasetId` → 返回 `QueryResult`；带**未被该屏引用**的 `datasetId` → 该项为 `{"error":{"code":"B0542"}}`，同批其它项照常返回
- [ ] License 未导入时 `/api/publish/*` 仍可访问（白名单生效），而 `/api/screens/*` 返回 `B0520`；
  授权过期超宽限后 `/api/publish/*` 同步返回 `B0520`（D8=C），宽限内两者均放行
- [ ] `viewer` 令牌调 `POST /api/datasets/query/batch`：屏内（被某张已发布大屏引用）数据集正常返回、屏外数据集该项 `B0542`；`dev` 令牌查同一屏外数据集不受限（范围收敛口径见 §6.3）
- [ ] 上传非图片后缀伪装文件到 `POST /api/screens/{id}/thumb` → `A0100`（`fieldErrors.file`）；换图后旧 URL 返回 404；`PUT /screens/{id}` 省略 `thumb` 即清空并删除文件；`GET /api/files/screen/..%2f..%2fx` → 404
- [ ] 大屏 20 个组件绑定同一数据集，进入预览只发出 1 次批量取数请求
- [ ] 元数据库切换到 MySQL / PostgreSQL / SQL Server 后，接口行为与响应结构完全一致
