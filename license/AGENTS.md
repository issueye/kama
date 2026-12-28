# ls · 授权签发台（license）领域规范

> 本文件是 ls 子系统的领域红线与实现约束，**在根 `AGENTS.md` 之下**；两者冲突以根文件为准。
> 开发流程（看板闭环、契约先行、DoD 门禁、提交规范）见根 `AGENTS.md` §2。

---

## 0. 定位与形态

- **签发端**：持有 Ed25519 私钥，新签发 `KAMA-LICENSE-V2` 授权文件（存量 V1 验签兼容）；对应验签端是 `bi`（只验签、不签发）。
- **服务形态**：仅 Web。`cmd/license web` 启动 HTTP 服务（adminserver 内核），默认监听 `127.0.0.1:7800`。
  历史 CLI 子命令（`keygen` / `import` / `list` / `sign` / `verify` / `show`）**已移除**，
  密钥生成/轮换、注册文件导入、签发/验签均在 Web 内完成（见 `cmd/license/main.go`）。
  「注册文件导入」另有 Web 端点（见契约 §4）。
- **框架**：后端 `backend/pkg/adminserver` 微内核 + 本系统业务模块 `internal/modules/license`；
  前端 `@aluka/admin-web`（`AdminApp` 外壳）+ `chestnut` 组件库。

---

## 1. 领域红线（违反即返工）

1. **授权文件格式冻结**
   新签发格式为 `KAMA-LICENSE-V2.<base64url(payload)>.<base64url(signature)>`
   （签名对象 `KAMA-LICENSE-V2.`+载荷字节，载荷尾部 `kid`/`seq`）；存量 V1
   （签名对象为载荷字节）验签口径永不改变。载荷字段顺序即签名字节布局——
   **任何字段增删或重排都必须先改契约，并同步 bi 验签端；新增字段只能尾部追加且 omitempty**。
   载荷的序列化一律走 `backend/pkg/license`，**禁止**在宿主里自行 `json.Marshal` 载荷。

2. **签发闸门不可削弱**
   `ValidateForIssue`（时间窗、版本白名单、配额/功能键白名单、专业版配额下限、机器指纹 32 位 hex）
   与注册文件比对 `ValidateAgainstRegistry` 必须在**落库前**执行；放宽任一条都要有明确依据并记入契约。

3. **私钥形态与路径**
   `./keys/ed25519.key`（0600；明文 base64 存量兼容，新轮换在注入
   `LICENSE_KEY_PASSPHRASE` 时为 `KAMA-ENCRYPTED-KEY-V1` 口令加密单行，D7=A）/
   `./keys/ed25519.pub`（0644，轮换归档旧公钥至 `archive/<kid>.pub`）；
   默认拒绝覆盖，写入前校验公私钥配对；环境变量 `LICENSE_KEY` / `LICENSE_PUB` 可覆盖路径。
   **私钥、口令严禁入库、严禁打印、严禁写日志**（日志只允许输出指纹）；口令只经环境变量注入。

4. **SSO 只管控制台身份**：仅允许 Authorization Code + PKCE S256、RS256 与 nonce；外部身份必须映射本地 string user ID，
   `state`/ticket 只落 hash 且一次性消费，verifier/nonce 加密。OIDC client secret 与 Ed25519 私钥分离；
   私钥、密钥路径、公钥内容与签发数据严禁进入 claims、headers、URL、日志或审计详情。SSO 不授予任何签发权限，
   默认关闭、AutoProvision 默认关闭、默认/组映射角色禁止 admin，本地 fallback 始终保留。

5. **仅回环**：`server.host` 必须为 `127.0.0.1` —— 签发台不对外暴露。

6. **签发记录不可变**：`license_record` 保存授权原文（`token`），下载与校验都直接读它；
   **不得重序列化**（重序列化会让历史授权的签名失效）。

7. **业务码分层**：领域专属码（`B0500` / `B051x`）留在本系统模块内；跨系统通用码一律用 `backend/pkg/errcode`。

---

## 2. 目录地图（迁移后）

```
license/
├── AGENTS.md                     # 本文件
├── docs/02-api-contract.md       # ★ 接口契约（唯一事实源）
├── scripts/build.ps1 | build.sh  # 前端构建 + 单二进制
├── server/
│   ├── cmd/license/main.go           # 仅启动 Web（adminserver）
│   ├── configs/config.yaml       # adminserver 配置（host/port/db/auth...）
│   └── internal/
│       ├── modules/license/      # 授权域模块：entity/repository/service/handler/keys/registry/dashboard
│       └── static/               # 前端产物 embed
└── web/src/                      # AdminApp 外壳 + 领域页（dashboard / license / keys）
```

---

## 3. 迁移期一次性事项（已于 2026-10-11 实现）

- **启动期幂等数据迁移**（`internal/modules/license/legacy_migrate.go`，在框架 AutoMigrate 前运行）：
  检测旧版（string 主键）RBAC 结构后，把旧表 `sys_permission/sys_role/sys_user/sys_user_role/sys_role_permission/sys_audit/sys_user_preference/sys_sso_identity_link`
  **重命名归档为 `*_legacy`**，交由框架以 uint 主键重建并重新播种；业务数据（`license_record` / `license_setting`）与密钥文件不受影响；
  迁移前自动备份 `data/<dsn>.bak`；幂等（迁移后无 `group_name` 列即跳过）。
- **权限码统一**：权威码为 `dashboard` / `license:list|sign|download|delete` / `license:registry:write` / `key:read` / `key:rotate`
  （旧 `dashboard:view`/`license:read`/`key:generate` 已废弃，见契约 §10 映射表）。
- 业务自有键值表为 `license_setting`（避免与框架 `sys_setting` 同表冲突）。

---

## 4. 提交前自检清单

- [ ] 契约（`docs/02-api-contract.md`）是否**先于**代码更新？
- [ ] 是否动过载荷字段顺序或序列化路径？（若动：bi 侧是否同步、bi 的测试与 e2e 是否跑过？）
- [ ] 签发闸门与注册文件比对是否仍全部生效（含测试）？
- [ ] 私钥是否仍不入库、不打印，路径与权限位不变？
- [ ] `gofmt -l .`、`go vet ./...`、`go test ./...`、`npm run typecheck`、`npm run build` 是否全绿？
