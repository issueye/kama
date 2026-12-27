# kama · BI 大屏系统 + 授权管理系统

kama 是一个 Go 单体仓库，含两个互相配合的业务系统与三份共享层：

| 目录 | 系统 | 端口（后端 / 前端 dev） | 一句话 |
| :--- | :--- | :--- | :--- |
| `bi/` | **BI 大屏系统** | `8099` / `5181` | 大屏设计器 + 全屏投放；授权**验签端** |
| `license/` | **授权管理系统**（通用型） | `7800`（仅回环） / `5189` | 按产品签发 `KAMA-LICENSE-V1` 离线授权文件；授权**签发端** |
| `backend/` | Go 共享包 | — | `adminserver` 微内核、`license` 授权内核、`quota` 配额门禁 |
| `frontend/chestnut` | UI 组件库 | — | 语义 token 驱动的 React 组件库 |
| `frontend/admin-web` | 管理端外壳 | — | `AdminApp` 声明式装配 + 内置系统页 |
| `docs/` | 仓库级规范 | — | UED 规范、授权体系设计、注册文件格式规范 |

> 开发前先读 [AGENTS.md](AGENTS.md)（总纲）。各系统的领域红线见 `bi/AGENTS.md`、`license/AGENTS.md`。

## 环境要求

- Go ≥ 1.25、Node ≥ 18、npm ≥ 9
- 首次拉取后**先构建两个共享前端库**（宿主的 `tsc` 依赖它们的 `dist/`）：

```bash
cd frontend/chestnut  && npm install && npm run build
cd frontend/admin-web && npm install && npm run build
```

## 一键构建（单二进制，前端内嵌）

```bash
pwsh -File license/scripts/build.ps1   # → license/bin/license.exe
pwsh -File bi/scripts/build.ps1        # → bi/bin/bi.exe
# 或 bash scripts/build.sh
```

## 本地开发

```bash
# 授权管理系统（先起，负责签发）
cd license/server && go run ./cmd/license            # http://127.0.0.1:7800
cd license/web && npm install && npm run dev          # http://127.0.0.1:5189（/api → 7800）

# BI 大屏系统
cd bi/server && go run ./cmd/server -config configs/config.yaml   # http://127.0.0.1:8099
cd bi/web && npm install && npm run dev                           # http://127.0.0.1:5181（/api → 8099）
```

两个系统首次打开都会进入**初始化向导**，创建首个管理员即可。

## 授权链路（两个系统怎么配合）

```
license（签发端）                          bi（验签端）
┌──────────────────────┐                  ┌──────────────────────────┐
│ 1. 密钥管理 → 生成密钥对 │   公钥(base64)   │ 3. 平台设置 → 填入验签公钥  │
│ 2. 产品管理 → 导入注册文件│ ───────────────▶ │ 4. 复制机器指纹            │
│    （bi 的 license-     │                  │    回传给签发人            │
│     registry.json）     │   指纹            │                          │
│ 5. 签发授权：选产品 bi、  │ ◀─────────────── │                          │
│    版本/配额/功能、指纹   │   .license 文件  │                          │
│ 6. 下载 .license        │ ───────────────▶ │ 7. 导入授权 → 验签放行      │
└──────────────────────┘                  └──────────────────────────┘
```

- 授权文件格式：`KAMA-LICENSE-V1.<payload>.<signature>`（Ed25519），两端共用 `backend/pkg/license`；
- 产品的版本/配额/功能**全部由该产品的注册文件声明**，签发端与内核都不内置任何产品白名单；
- `license` 内置 `bi` 产品种子，开箱即可为 BI 签发。

## 验证命令

```bash
cd backend && gofmt -l . && go vet ./... && go test ./...
cd frontend/chestnut && npm run typecheck && npm run test && npm run build
cd frontend/admin-web && npm run typecheck && npm run build
cd bi/server && gofmt -l . && go vet ./... && go test ./...
cd bi/web && npm run typecheck && npm run test && npm run build
cd license/server && gofmt -l . && go vet ./... && go test ./...
cd license/web && npm run typecheck && npm run build
```

## 血缘

由 `aluka_cloud` monorepo 的 `bi`（BigBI）与 `ls`（lsd）连同共享层整体迁出；
`ls` 迁出时通用化为产品无关的授权管理系统（产品管理 / 客户管理 / 授权生命周期 / 内核去 BigBI 化）。
