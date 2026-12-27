# quota · 通用配额门禁框架

Aluka Cloud 生态共享的配额门禁包：业务系统通过 `license-registry.json`
声明式描述配额/功能/版本，本包提供注册文件解析与 Gin 中间件自动拦截，
业务 Service 零侵入。

## 设计目标

| 目标 | 说明 |
|------|------|
| 声明式注册 | 新增系统 = 新增一份 JSON 注册文件，零代码接入 |
| 零侵入 | 配额检查由中间件自动完成，Service 无需感知配额存在 |
| 跨系统复用 | bi / cc / admin_template 统一使用本包，不各自实现 |
| 可测试 | 配额逻辑集中在中间件测试，不分散在各 Service |

## 使用示例（业务系统后端）

```go
// 1. 加载内嵌的注册文件（licence-registry.json 随二进制分发）
data := static.RegistryJSON() // 或 os.ReadFile("./license-registry.json")
registry, err := quota.ParseRegistry(data)
if err != nil {
    // 注册文件解析失败 → 降级为无配额限制模式，服务照常启动
}

// 2. 注册计数函数（repo → CountAll 映射）
counters := map[string]func(context.Context) (int64, error){
    "screen":       screenRepo.CountAll,
    "template":     templateRepo.CountAll,
    "member":       userRepo.CountAll,
    // ...
}

// 3. 挂载中间件（顺序：门禁 → 配额 → 认证 → 权限）
api.Use(middleware.License(licenseSvc))                    // 授权门禁（已有）
api.Use(quota.Middleware(licenseSvc, registry, counters))  // 配额门禁（本包）
```

`licenseSvc` 只需实现 `QuotaChecker` 接口：

```go
type QuotaChecker interface {
    CheckQuota(ctx context.Context, key string, current int64) error
}
```

## 中间件行为

- 仅拦截 `POST` / `PUT` 创建类请求；`GET` 等读操作不受配额限制；
- 按注册文件 `quotaResources` 的"方法+路径"正则匹配，命中后调用计数函数统计当前用量；
- 计数函数缺失或计数失败 → 记录 warning 并放行（防业务误伤）；
- 超限 → 透出 `CheckQuota` 返回的业务错误（如 B0100）；
- `registry` 为 nil → 整体放行（降级模式）。

## 注册文件（license-registry.json）

```json
{
  "system": "bi",
  "systemName": "BI 大屏系统",
  "version": "1.0",
  "editions": {
    "free": { "name": "免费版", "quotas": { "screen": 5 }, "features": [] }
  },
  "quotaDefs":  { "screen": { "label": "大屏数量", "unit": "个" } },
  "featureDefs": { "script_engine": { "label": "脚本引擎" } },
  "quotaResources": [
    { "quotaKey": "screen", "pathPattern": "^POST /api/screens$" }
  ]
}
```

完整字段说明见 `docs/注册文件格式规范.md`；新增系统接入步骤见 `docs/新增系统接入指南.md`。

## 校验规则（ParseRegistry / ValidateRegistry）

- `system` / `editions` / `quotaDefs` / `featureDefs` 必填；
- 每个版本的配额预设必须**完整覆盖** `quotaDefs`（版本预设完整性）；
- 配额值必须为正数或 -1（无限）；
- 版本内功能键必须在 `featureDefs` 中；
- 资源路径正则必须合法，`quotaKey` 必须在 `quotaDefs` 中。

## 测试

```bash
cd backend && go test ./pkg/quota/
```