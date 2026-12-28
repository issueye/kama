# BI 大屏系统后端（server/）

拖拽式 BI 大屏平台的 Go 后端：REST API + 动态数据源取数 + 授权/配额门禁。

服务基于共享框架 `backend/pkg/adminserver`（微内核 + Module 插件）运行：
进程生命周期、配置、数据库、DI、HTTP 引擎与鉴权中间件、以及认证/RBAC/用户偏好/系统设置/审计/初始化向导都由框架提供；
BI 只贡献业务模块（`internal/modules/`：平台域/基础数据/数据/大屏/模板/资源/公告）。

接口契约以 [docs/04-api-contract.md](../docs/04-api-contract.md) 为准（改接口先改契约文档）。

## 快速启动

```bash
go mod tidy
cp configs/config.yaml configs/config.local.yaml   # 按需修改；config.yaml 为默认模板
go run ./cmd/server                                # 默认 :8099（配置见 configs/config.yaml）
curl http://127.0.0.1:8099/healthz                 # {"status":"ok",...}
```

首次启动自动完成：元数据库建表（框架 `sys_*` + BI `bi_*`/部门/字典）→ 幂等种子（框架内置角色与菜单 / BI 权限目录 /
演示数据源与数据集 / 已发布演示大屏 / 3 个内置模板）→ 演示业务库 `data/demo.db` 自建示例表与数据。
生产模式（非 debug）下 `BI_AUTH_JWT_SECRET` 与 `BI_SECURITY_DATASOURCE_KEY` 必须经环境变量注入随机值，
为空或已知默认值时拒绝启动（debug 放行并告警）。

无有效授权时只有白名单接口可用（`/api/auth/`、`/api/settings*`、`/api/license`、`/api/setup/`、`/api/features`、`/api/preferences`、`/api/publish/`），
其余返回 `B0520`；在平台设置页（`/system/platform`）导入授权后放开。

账号：默认**不播种任何账号**（`seedDemoUsers: false`），首次启动走初始化向导创建首个管理员。
仅当显式开启 `seedDemoUsers`（本地演示）时才播种 `admin` / `dev` / `viewer` 演示账号，口令见种子代码，
开启后登录须立即改密，切勿在对外环境开启。

## 接口冒烟自测（B18）

前置：服务已启动。脚本覆盖 DOC-04 §8 全部可自动化条目（认证、越权、SQL 网关、缺参、取数、组件全量保存幂等、发布状态机、投放门槛），末尾自动清理自建数据：

```bash
bash scripts/smoke_test.sh
# 自定义目标 / 口令：
BASE_URL=http://127.0.0.1:9000 ADMIN_PASS='xxx' bash scripts/smoke_test.sh
```

依赖 bash + curl + python3（Windows Git Bash 自带即可）。§8 中两条人工条目（20 组件同数据集单次批量请求 → 前端 F16 验收；元数据库切换行为一致 → 切配置后重跑本脚本）。

## 配置

配置文件 `configs/config.yaml`，环境变量按 `BI_` + 路径大写下划线覆盖，生产必改项加粗：

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| `BI_SERVER_PORT` | `8099` | 监听端口（默认监听 127.0.0.1） |
| `BI_DATABASE_DRIVER` | `sqlite` | 元数据库：sqlite / mysql / postgres / sqlserver |
| `BI_DATABASE_DSN` | `data/bi.db` | 各驱动 DSN 见下节 |
| **`BI_AUTH_JWT_SECRET`** | 空（须注入） | JWT 签名密钥，生产为空/已知默认值拒绝启动 |
| **`BI_SECURITY_DATASOURCE_KEY`** | 空（须注入） | 数据源口令加密密钥，32 字节 hex（64 字符），生产必须注入 |
| `BI_QUERY_MAXROWS` / `BI_QUERY_HARDMAXROWS` / `BI_QUERY_TIMEOUTSEC` | 1000 / 10000 / 10 | 取数行数上限与超时 |
| （前端托管） | 内嵌 | 前端构建产物经 `go:embed` 内嵌 `internal/static/dist`，无 static.dir 配置 |

切换元数据库示例（MySQL / PostgreSQL / SQL Server）见根 [README](../README.md#切换元数据库)。生产建议元数据库用 MySQL/PostgreSQL（SQLite 写并发受 `maxOpenConns=1` 限制）。

## 目录结构

```
server/
├── cmd/server/main.go        # 入口：配置 → DI 容器 → 迁移 → HTTP 服务 → 优雅退出
├── configs/config.yaml       # 配置模板
├── scripts/smoke_test.sh     # 接口冒烟自测（B18）
├── data/                     # SQLite 元数据库 + 演示库（gitignore）
└── internal/
    ├── config/               # 宿主配置段 + env 覆盖 + 校验
    ├── modules/              # ★ 唯一装配层（adminserver.Module，do.Provide 只在此处）
    ├── model/
    │   ├── entity/           # 表映射（PO），sys_* / bi_*
    │   └── types/            # JSONRaw 等跨方言字段类型
    ├── repository/           # GORM 查询（不含业务规则）
    ├── service/              # 业务规则 / 事务 / 权限语义（不 import gin）
    ├── handler/              # 参数绑定与响应（不写业务）
    ├── transport/http/       # 路由注册 + 中间件 + 静态托管（SPA fallback）
    ├── driver/               # 动态数据源连接池 + SQL 安全网关 + 取数执行
    ├── migrator/             # AutoMigrate + 注册表式幂等种子
    └── pkg/                  # filestore 等 BI 本地包（通用包在仓库根 backend/pkg）
```

## 安全模型（运维必读）

- **SQL 网关**（`internal/driver/guard.go`）：用户自定义 SQL 在业务库上**真实执行**，平台侧四重约束——只读白名单（仅 SELECT/WITH，词法级去注释后扫描 25 个黑名单关键字）、`:name` 参数全量走驱动绑定（零字符串拼接）、查询超时、强制行数上限。**仍强烈建议业务数据源配置只读账号**，这是最后一道也是最硬的一道防线。
- **数据源口令**：AES-256-GCM 加密存储（`password_cipher`），任何出参恒为掩码 `******`，日志全链路不落口令/密文/DSN。
- **认证**：JWT HS256 双令牌（access/refresh），refresh 不能访问业务接口；接口权限按 45 个权限编码（如 `bi:screen:design`）校验，权限变更 60s 内生效（进程内缓存）。

## 测试

```bash
go vet ./... && go test ./... && go build ./...
```

repository/service 层为真 SQLite 集成测试（临时库，无需外部服务）；SQL 网关、令牌、加密、路由冒烟均有独立用例。可选：`BI_TEST_MYSQL_DSN` 等环境变量跑多方言（当前未接入，标注于 DOC-02 §9）。

## 已知限制

- JWT 无吊销机制：登出/改密后旧 access token 在过期前仍有效（默认 120 分钟），生产建议调短 `accessTTLMin`；吊销黑名单列入 v2。
- SQL Server 数据源 DSN 模板默认 `encrypt=disable`（避免无证书环境连不上），生产应显式启用加密。
- 批量取数为串行执行，超大屏（20+ 组件）场景待并发化。
- 多方言（MySQL/PG/SQLServer）行为一致性未在 CI 中自动验证，切换后请重跑冒烟脚本。
