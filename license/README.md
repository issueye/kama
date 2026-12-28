# ls · BI 大屏系统 离线授权签发台（License Issuer）

ls 是为 BI 大屏系统 大屏平台签发**离线授权文件**的签发端。它持有一对 Ed25519 密钥中的私钥，
为客户签出形如下式的单行授权文件；BI 大屏系统 服务端内嵌对应公钥，验签通过后按授权内容放行专业版/企业版权益：

```
KAMA-LICENSE-V1.<payload>.<signature>
```

- `payload`：授权载荷 JSON 的 **base64.RawURLEncoding**（无填充）编码；
- `signature`：对 **payload 原始字节** 的 **Ed25519** 签名（crypto/ed25519，标准库）的 RawURLEncoding 编码；
- 验签方使用文件内解码出的原始载荷字节验签，**不做任何重序列化**——因此签发端对载荷 JSON 的字段顺序保持稳定布局。
  格式已冻结，任何字段增删或重排都须先改契约并同步 BI 大屏系统 验签端（见 `AGENTS.md` §1.1）。

> **形态**：仅 Web —— `cmd/license` 只启动 HTTP 服务，监听 `127.0.0.1:7800`（不对外暴露）。
> 历史上存在的 CLI 子命令（`keygen` / `import` / `list` / `sign` / `verify` / `show`）已于 2026-09-24 的框架迁移中**废弃**：
> 其中「注册文件导入」改为 Web 端点（授权管理页 →「导入注册文件」），其余能力由 Web 页面覆盖。

## 架构

- **后端**：`backend/pkg/adminserver` 微内核（配置 / 日志 / 数据库 / DI / 中间件 / RBAC / 审计 / 设置 / 偏好 / 初始化向导）
  \+ 本系统业务模块 `internal/modules/license`（授权签发、密钥、注册文件、工作台贡献）；
- **验签内核**：`backend/pkg/license`（载荷定义、白名单、签发闸门、编解码签名）；
  与 BI 大屏系统 验签端**共用同一实现**（2026-09-24 收敛，此前两侧各有一份逐字节兼容的副本）；
- **前端**：`@aluka/admin-web`（`AdminApp` 外壳 + 登录 / 初始化向导 / 个人中心 / 用户 / 角色 / 权限 / 审计 / 设置）
  \+ `chestnut` 组件库；本系统只保留三个领域页（工作台 / 授权管理 / 密钥管理）。

```
license/
├── AGENTS.md                     # 领域红线（格式冻结、签发闸门、私钥形态、仅回环…）
├── docs/02-api-contract.md       # ★ 接口契约（唯一事实源）
├── scripts/build.ps1 | build.sh  # 一键构建（前端 + 单二进制）
├── server/
│   ├── cmd/license/main.go           # 启动 Web 服务（唯一形态）
│   ├── configs/config.yaml       # 服务配置（server/database/auth/log/static）
│   └── internal/
│       ├── modules/license/      # 授权域模块（entity/repository/service/handler/keys/registry/dashboard）
│       └── static/               # 前端构建产物 embed（SPA 托管）
├── web/src/                      # AdminApp 外壳 + pages/{dashboard,license,keys}
└── examples/                     # 授权载荷示例（customer.json / customer.license）
```

## 构建与运行

依赖 Go 1.25+；前端构建需要 Node 18+。

```bash
# 一键构建：前端 → server/internal/static/dist → 单二进制
pwsh scripts/build.ps1            # Windows
bash scripts/build.sh             # Linux / macOS

# 或分步构建
cd web && npm install && npm run build
cd ../server && go build -o ../bin/license.exe ./cmd/license

# 运行（默认读 server/configs/config.yaml；可用 LICENSE_* 环境变量覆盖）
cd server && ../bin/license.exe       # → http://127.0.0.1:7800
```

> 前端开发：`cd web && npm run dev`（5189，`/api` 代理到 7800）。
> 内嵌产物 `server/internal/static/dist` **随仓库跟踪**（根 AGENTS.md §2.5）：前端重新构建后哈希变化需一并提交。

### Base OIDC 控制台登录

`server/configs/config.yaml` 的 `sso` 段为 typed YAML，默认关闭；可用 `LICENSE_SSO_ENABLED`、`LICENSE_SSO_ISSUER`、
`LICENSE_SSO_CLIENT_ID`、`LICENSE_SSO_CLIENT_SECRET`、`LICENSE_SSO_TRANSACTION_KEY`、`LICENSE_SSO_ALLOWED_ORIGINS`、
`LICENSE_SSO_REDIRECT_URI`、`LICENSE_SSO_AUTO_PROVISION`、`LICENSE_SSO_DEFAULT_ROLE` 覆盖。开发 callback 固定为
`http://127.0.0.1:5189/api/auth/sso/base/callback`。

启用后使用 Authorization Code + PKCE S256、RS256 ID Token 与 nonce，外部 `(provider, issuer, subject)` 映射到本地
**string user ID**，再签发现有本地双 JWT。`autoProvision` 默认关闭，默认/组映射角色禁止 `admin`，本地账号登录始终保留。
OIDC client secret 与 Ed25519 签发私钥分离；私钥、密钥目录、公钥内容与签发数据不得进入 OIDC claims、请求头、URL、日志或审计详情。

## 密钥管理（Web）

首次进入「密钥管理」页会提示签发密钥尚未生成，在该页生成（或在确需换钥时轮换）：

- 私钥 `./keys/ed25519.key`（0600）、公钥 `./keys/ed25519.pub`（0644）；
- **私钥口令加密（D7=A）**：环境变量 `LICENSE_KEY_PASSPHRASE` 注入后，轮换新私钥以
  `KAMA-ENCRYPTED-KEY-V1`（PBKDF2+AES-GCM）加密落盘，存量明文可在密钥页原地加密迁移；
  无口令兼容明文并告警，错口令签发拒绝。口令不落库、不打印；
- 路径可用环境变量 `LICENSE_KEY` / `LICENSE_PUB` 覆盖；默认拒绝覆盖已有密钥，轮换需在页面显式确认；
- 轮换前旧公钥归档至 `keys/archive/<kid>.pub`，分发到验签端附加清单后旧授权重叠期继续可验；
- 私钥与口令**严禁入库、严禁打印**（日志只输出指纹）；备份/恢复见 `docs/密钥备份与恢复.md`。

## 数据与一次性迁移

- 数据库：SQLite `./data/license-admin.db`（以 `server/` 为工作目录）；
- 启动期幂等迁移：权限表由旧结构（string 主键 + `group_name`）原地迁移为框架结构
  （uint 主键 + `parent_id/type/route/icon/status`），角色补 `code`、`description` → `remark` 搬运，
  角色-权限绑定按「旧码 → 新码」映射表重建（映射表见 `docs/02-api-contract.md` §10.4）；
- 迁移前自动备份 `data/license-admin.db.bak`；迁移失败即中止启动并输出恢复指引（旧表以 `sys_permission_legacy` 归档）。

## 白名单与版本预设

配额键（10 个）：`screen` `template` `composite` `datasource` `dataset` `member` `announcement`
`assetStorageMB` `widgetsPerScreen` `minRefreshSec`；取值为正整数或 `-1`（无限），`0` 非法。

功能键（7 个）：`script_engine` `http_datasource` `screen_export` `screen_import`
`watermark_free` `custom_branding` `open_api`。

| 配额 | free | professional | enterprise |
| --- | --- | --- | --- |
| screen | 5 | 50 | -1 |
| template | 3 | 30 | -1 |
| composite | 5 | 50 | -1 |
| datasource | 2 | 20 | -1 |
| dataset | 5 | 50 | -1 |
| member | 3 | 20 | -1 |
| announcement | 1 | 10 | -1 |
| assetStorageMB | 200 | 5120 | -1 |
| widgetsPerScreen | 30 | 100 | -1 |
| minRefreshSec | 30 | 5 | 1 |

功能预设：free 全关；professional 开 `script_engine` `http_datasource` `screen_export`
`screen_import` `watermark_free`；enterprise 七项全开。
（预设数值以 BI 大屏系统 服务端为准，此处供对比与专业版下限校验。）

## 与 BI 大屏系统 的对接流程

1. **客户回传指纹**：客户管理员在 BI 大屏系统「授权管理」页查看本机**机器指纹**（32 位 hex）并发送给供应商；
2. **供应商签发**：在签发台的「授权管理」页点「签发授权」，填入指纹（多台可逗号分隔成数组），
   需要指定目标系统时先在「导入注册文件」导入客户系统的注册文件，签发时即按其白名单与预设校验；
3. **客户导入**：客户管理员在 BI 大屏系统「授权管理」页导入该授权文件，页面即时展示版本、配额与功能生效情况；
4. **核验链路**：「授权管理」页可对任意授权原文做「校验」（原 `license verify` 的 Web 化），
   BI 大屏系统 端验签失败或授权过期时自动按免费版降级运行。

> 未绑定指纹（`fingerprints` 为空）的授权为不绑机授权，任意机器可激活，仅建议用于演示/联调。

## 测试

```bash
cd server && gofmt -l . && go vet ./... && go test ./...   # 后端全量（含全链路 API）
cd web && npm run typecheck && npm run build               # 前端零诊断 + 构建

# 共享验签内核（含黄金样本字节级断言：文件内载荷字节 == 规范序列化结果）
cd backend/pkg && go test ./license/...
```

覆盖范围：授权内核（编解码 / 白名单 / 签发闸门 / 注册文件闸门，19 个用例）、密钥管理（生成 / 落盘 / 加载 / 配对校验）、
迁移与种子（幂等、旧版 JSON 导入）、全链路 API（登录限流 / RBAC 闸门 / 用户-角色 CRUD /
签发 → 下载 → 验签 → 删除 / 工作台与审计，经 DI + 路由全栈运行）。

## 与 BI 大屏系统、框架的关系

- BI 大屏系统（`bi`）是**验签端**：内嵌公钥、导入授权文件、按授权放行权益。两侧共用 `backend/pkg/license`，
  格式逐字节一致 —— **改格式必须同步 BI 大屏系统 并跑其测试与 e2e**（`cd bi/web && npm run e2e`）；
- 本系统的通用后台能力（认证 / RBAC / 审计 / 设置 / 偏好 / 初始化向导）来自 `backend/pkg/adminserver` 内建模块，
  前端外壳与内置页来自 `@aluka/admin-web`；
- 扩展方式：后端按 `internal/modules/*` 模块契约新增域能力，前端按契约在 `App.tsx` 声明业务路由，
  接口一律先更新 `docs/02-api-contract.md`（根 AGENTS.md §2.1 契约先行）。
