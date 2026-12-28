# 授权管理系统 · 接口契约（唯一事实源）

> 本文件是 license 前后端接口的**唯一事实源**：任何接口改动必须先改本文件、再改代码（根 `AGENTS.md` §2.1）。
> 实现边界：**框架端点**由 `backend/pkg/adminserver` 的内置模块提供（auth / rbac / audit / setting / preference / setup）；
> **领域端点**由 `license/server/internal/modules/license` 提供。前端统一消费 `@aluka/admin-web` 的 AdminApp 与内置页面。
>
> 通用化口径：本系统是**产品无关**的签发端。签发必须选择**产品**，产品的版本 / 配额 / 功能全部由该产品的
> 注册文件（`license-registry.json`，格式见根 `docs/注册文件格式规范.md`）声明；签发端与共享内核都不内置任何产品白名单。

---

## 0. 通用约定

- Base path `/api`；服务**仅监听 `127.0.0.1:7800`**（签发端持私钥，不对外暴露）。
- 统一响应包：`{ code, message, data, traceId }`，成功 `code = "00000"`。
- 鉴权：`Authorization: Bearer <accessToken>`；过期用 `refreshToken` 静默换新（双令牌）。
- 分页：请求 `page`（默认 1）、`pageSize`（默认 20）；响应 `{ list, total, page, pageSize }`。
- 参数校验失败：HTTP 400 + `A0100` + `data.fieldErrors`（字段级错误）。
- 时间字段：`issuedAt`/`createdAt` 等为 RFC3339；`expiresAt = null` 表示**永久授权**。
- 授权文件格式（P3-3）：新签发为 `KAMA-LICENSE-V2.<payload>.<signature>`，Ed25519，
  签名对象为 `KAMA-LICENSE-V2.` + 载荷原始字节（域分离），载荷尾部携带 `kid`
  （签发公钥指纹，SHA-256 前 8 字节 hex）与单调 `seq`；存量 `KAMA-LICENSE-V1`
  （签名对象为载荷原始字节）验签端永久兼容。载荷字段顺序即签名字节布局，
  新增字段只能尾部追加且 `omitempty`（内核 `backend/pkg/license`）。
  解析硬化：文本上限 64KiB、载荷上限 32KiB、重复键与未知字段一律拒绝。

### 0.1 领域业务码

| 码 | HTTP | 含义 |
| :--- | :--- | :--- |
| `B0500` | 500 | 签名密钥不可用（未生成 / 加载失败） |
| `B0510` | 400 | 签发闸门拒绝：产品不存在或已停用、版本/配额/功能不在产品白名单、时间窗或指纹非法 |
| `B0511` | 400 | 授权文件校验失败（复核验签不过） |
| `B0512` | 409 | 授权编号已存在 |
| `B0513` | 409 | 换钥被拒绝（需显式确认 `{"confirm":"REPLACE"}`） |
| `B0514` | 409 | 产品已被授权记录引用，不能删除 |
| `B0515` | 409 | 客户已被授权记录引用，不能删除 |
| `B0516` | 409 | 授权记录已撤销，不能下载 |
| `B0517` | 400 | 注册文件不合法（JSON/结构/白名单校验失败） |
| `B0518` | 409 | 授权记录当前状态不允许该操作（如重复撤销 / 恢复一条有效授权） |

---

## 1. 初始化向导（框架，免鉴权）

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/setup/status` | 免鉴权 | `{initialized, userCount, dbConfigured, driver, display}` |
| POST | `/api/setup/db-test` | 免鉴权 | 测试数据库连接（不落盘） |
| POST | `/api/setup/db` | 免鉴权 | 保存数据库配置（重启生效） |
| POST | `/api/setup` | 免鉴权 | 创建首个管理员（已初始化时 B0530） |

> 全新部署首启数据库无账号时，`userCount = 0`，`initialized = false`，前端自动进入 `/setup` 向导创建首个管理员；初始化完成后 `initialized = true`，前端直接重定向至 `/login` 登录页。

---

## 2. 认证（框架）

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| POST | `/api/auth/login` | 免鉴权 | 登录；失败不区分账号是否存在（A0210） |
| POST | `/api/auth/refresh` | 免鉴权 | 刷新双令牌 |
| POST | `/api/auth/logout` | 登录 | 退出（落审计） |
| GET | `/api/auth/me` | 登录 | 用户资料 + `roles` + **`permissions`** |
| GET | `/api/auth/menus` | 登录 | 当前用户可见菜单树（catalog/menu，多级） |
| PUT | `/api/auth/profile` | 登录 | 修改本人资料（nickname / email / phone / avatar） |
| PUT | `/api/auth/password` | 登录 | 修改本人口令（原口令错误 A0411） |

### 2.1 Base OIDC SSO（默认关闭）

SSO 只管理控制台登录，不把 Ed25519 私钥、签发能力、密钥路径或任何授权签发数据交给 IdP。

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/auth/providers` | 免鉴权 | `{providers: [{id:"base", name, loginUrl, deviceEnabled:false}], localLoginEnabled:true}`；关闭时 `providers=[]` |
| GET | `/api/auth/sso/base/start` | 免鉴权 | 校验精确浏览器 Origin 后 302 到 Base；`redirect` 仅允许站内相对路径 |
| GET | `/api/auth/sso/base/callback` | 免鉴权 | Code+PKCE S256 回调；验证 RS256 ID Token、issuer/audience/exp/nonce，成功后 302 到 `/sso/callback?ticket=...&redirect=...` |
| POST | `/api/auth/sso/exchange` | 免鉴权 | `{ticket}` 一次性兑换本系统本地 `{accessToken, refreshToken, expiresIn, tokenType, user}` |
| POST | `/api/auth/sso/logout` | 登录 | 结束 SSO 辅助会话；仍保留本地 `/auth/logout` |

- provider 固定为 `base`；默认关闭、`autoProvision=false`、默认/组映射角色禁止 `admin`。
- `state`、ticket 只以 SHA-256 hash 落库且一次性消费；PKCE verifier 与 nonce 用 `LICENSE_SSO_TRANSACTION_KEY`（32 字节 hex）加密。
- OIDC client secret 与 Ed25519 私钥分离；私钥内容/路径、公钥内容与签发 claims 不进入 OIDC claims、请求头、URL、日志或审计详情。

---

## 3. 工作台（框架统计 + 授权域贡献）

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/dashboard` | `dashboard` | 框架统计 + 授权域统计与列表 + 最近动态 + 密钥状态 |

```json
// 响应 data
{
  "stats": {
    "users": 1, "roles": 3, "audit": 128, "loginToday": 4,
    "licenseTotal": 12, "licenseActive": 9, "licenseExpired": 2, "licensePermanent": 1, "licenseRevoked": 0,
    "products": 2, "customers": 5
  },
  "licenseByEdition":  { "professional": 8, "standard": 3, "trial": 1 },
  "licenseByProduct":  { "bi": 11, "crm": 1 },
  "licenseExpiringInDays": 30,
  "expiringSoon":   [ /* LicenseSummaryView[]（默认 5 条，按到期时间升序） */ ],
  "recentLicenses": [ /* LicenseSummaryView[]（默认 5 条，按签发时间倒序） */ ],
  "recentAudit":    [ /* 框架最近动态 */ ],
  "key": { /* KeyStatusView，见 §6 */ }
}
```

> `users/roles/audit/loginToday/recentAudit` 由内核保证；**其余键由授权域模块通过 `dashboard.Contributor` 贡献**，
> 属"业务贡献"——模块缺席时可能为空，前端必须按「业务区块可缺席」渲染（不得硬解构）。已撤销的授权不计入 `licenseActive`，但计入 `licenseTotal`。

---

## 4. 产品管理（领域）

产品 = 一个可被签发授权的系统，其身份由注册文件的 `system` 字段（下称**产品编码**）唯一确定。
注册文件经 `quota.ParseRegistry` 严格校验（未知字段、重复键、版本预设不完整一律拒绝）后**整份落库**；
再次导入同一编码即覆盖更新（编码不可改，改编码等于另一个产品）。

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/products` | `product:list` | 分页；Query：`keyword`（code/name 模糊）、`status`（`enabled`/`disabled`） |
| POST | `/api/products` | `product:create` | 导入注册文件创建产品；编码已存在返回 `A0100`（改用 PUT 覆盖） |
| GET | `/api/products/{id}` | `product:list` | 详情（含解析后的完整注册文件 `registry`） |
| PUT | `/api/products/{id}` | `product:update` | 替换注册文件（新文件的 `system` 必须与原编码一致）与备注 |
| PUT | `/api/products/{id}/status` | `product:update` | 启用 / 停用；停用后不可签发、不出现在签发下拉 |
| DELETE | `/api/products/{id}` | `product:delete` | 删除；已有授权记录引用时 `B0514` |
| GET | `/api/products/options` | 仅登录 | **全部**产品（含停用）的简表，按编码升序；签发表单、授权列表筛选与版本名翻译的数据源 |

```json
// ProductOption（GET /api/products/options；不要求 product:list——持 license:sign 即可按注册文件渲染签发表单）
{ "code": "bi", "name": "BI 大屏系统", "version": "1.0", "status": "enabled",
  "registry": { /* 注册文件对象原样；落库内容损坏时为 null，不影响其余产品 */ } }
// ProductSummaryView（列表项）
{ "id": 1, "code": "bi", "name": "BI 大屏系统", "version": "1.0", "status": "enabled",
  "editionCount": 3, "quotaCount": 10, "featureCount": 7, "resourceCount": 12, "licenseCount": 11,
  "remark": "", "createdAt": "2026-12-27T10:00:00Z", "updatedAt": "2026-12-27T10:00:00Z" }
// ProductDetailView = ProductSummaryView + { "registry": { /* 注册文件对象原样 */ } }
// ImportProductReq（POST /api/products、PUT /api/products/{id}）
{ "content": "{ \"system\": \"bi\", ... }" }            // 二选一：注册文件原始 JSON 文本
// 或 { "registry": { /* 注册文件对象 */ }, "remark": "" }
// 响应：{ "product": ProductDetailView, "created": true }   // created=false 表示覆盖了同编码产品
// PUT /api/products/{id}/status 请求：{ "status": "disabled" }
```

**产品编码规则**：与注册文件 `system` 一致，`^[A-Za-z][A-Za-z0-9_-]*$`；`system="*"` 的通配注册文件不允许作为产品导入（签发必须绑定具体产品）。

---

## 5. 客户管理（领域）

客户是可选的主数据：签发时可选择客户自动带入「授权对象」，授权列表可按客户筛选。客户改名不影响已签发授权（授权记录保存的是签发时的快照）。

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/customers` | `customer:list` | 分页；Query：`keyword`（name/contact 模糊） |
| POST | `/api/customers` | `customer:create` | 新建；名称重复 `A0100`（`fieldErrors.name`） |
| GET | `/api/customers/{id}` | `customer:list` | 详情 |
| PUT | `/api/customers/{id}` | `customer:update` | 修改 |
| DELETE | `/api/customers/{id}` | `customer:delete` | 删除；已有授权记录引用时 `B0515` |
| GET | `/api/customers/options` | 仅登录 | `{ id, name }` 简表，按名称排序，签发下拉数据源 |

```json
// CustomerView
{ "id": 3, "name": "杭州云启科技有限公司", "contact": "张三", "phone": "", "email": "zhang@example.com",
  "remark": "", "licenseCount": 4, "createdAt": "...", "updatedAt": "..." }
// CustomerReq（POST / PUT）
{ "name": "杭州云启科技有限公司", "contact": "张三", "phone": "", "email": "", "remark": "" }
```

---

## 6. 授权管理（领域）

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/licenses` | `license:list` | 分页；Query：`keyword`（licenseId / licensee / notes 模糊）、`edition`（精确）、`system`（产品编码）、`status`（`active`/`revoked`）、`customerId` |
| GET | `/api/licenses/{id}` | `license:list` | 详情（含授权原文 `token`） |
| POST | `/api/licenses` | `license:sign` | 签发；响应 `{ license, warnings }` |
| POST | `/api/licenses/verify` | `license:list` | 校验任意授权原文（不落库） |
| GET | `/api/licenses/{id}/download` | `license:download` | 下载授权文件，`Content-Disposition: attachment; filename="<licenseId>.license"`；已撤销 `B0516` |
| POST | `/api/licenses/{id}/revoke` | `license:revoke` | 撤销（台账标记；落审计）；请求 `{ "reason": "" }` 可选；重复撤销 `B0518` |
| POST | `/api/licenses/{id}/restore` | `license:revoke` | 恢复为有效；对有效记录操作 `B0518` |
| DELETE | `/api/licenses/{id}` | `license:delete` | 删除签发记录 |

```json
// LicenseSummaryView（列表/详情共用；Expired 由服务端按当前时间计算）
{ "id": "…", "licenseId": "BI-7K2M-4XQ9-2026-0001",
  "system": "bi", "productName": "BI 大屏系统",
  "edition": "professional", "licensee": "杭州云启科技有限公司",
  "customer": { "id": 3, "name": "杭州云启科技有限公司" },   // 或 null
  "quotas": { "screen": 100 }, "features": ["script_engine"],
  "issuedAt": "2026-09-24T10:00:00Z", "expiresAt": "2027-09-30T23:59:59Z",
  "fingerprints": ["0123456789abcdef0123456789abcdef"], "notes": "",
  "status": "active", "revokedAt": null, "revokedBy": "", "revokeReason": "",
  "keyFingerprint": "a1b2c3d4", "kid": "a1b2c3d4…", "seq": 42,
  "createdBy": "admin", "createdAt": "2026-09-24T10:00:00Z", "expired": false }
// LicenseDetailView = LicenseSummaryView + { "token": "KAMA-LICENSE-V2.…" }
// kid/seq 为 V2 签发元数据（存量 V1 记录省略）；seq 全局单调递增，验签端防降级依据

// SignReq（POST /api/licenses）
{ "system": "bi",                          // 必填：产品编码
  "customerId": 3,                         // 可选：带入授权对象
  "licenseId": "",                         // 留空自动生成
  "edition": "professional",               // 必填：须在该产品的 editions 内
  "licensee": "杭州云启科技有限公司",        // customerId 存在且留空时取客户名称
  "quotas": { "screen": 100 },             // 可选：键须在该产品 quotaDefs 内
  "features": ["script_engine"],           // 可选：null/省略 = 跟随版本预设
  "issuedAt": "2026-09-24T10:00:00Z", "expiresAt": "2026-12-23T10:00:00Z",
  "fingerprints": ["0123456789abcdef0123456789abcdef"], "notes": "",
  "permanentConfirmed": false }  // 永久授权显式确认开关，见下短周期口径
// SignResult
{ "license": { /* LicenseDetailView */ }, "warnings": ["minRefreshSec=2 低于 professional 预设值 5，请确认"] }
```

**签发校验（落库前全部执行）**

1. `system` 必填且对应产品存在并处于 `enabled`，否则 `B0510`；
2. 按该产品注册文件 `ValidateAgainstRegistry`：版本在预设内、配额/功能键在白名单内、专业版配额不低于预设；
3. 时间窗与短周期（决策 D2=A+C）：`expiresAt` 必须晚于 `issuedAt` 且晚于当前；
   **未填 `expiresAt` 且 `permanentConfirmed` 非 true 时按默认有效期签发**
   （`issuance.defaultValidityDays`，默认 90 天，环境变量 `LICENSE_DEFAULT_VALIDITY_DAYS`）；
   显式 `expiresAt` 的单次有效期不得超过上限（`issuance.maxValidityDays`，默认 90 天，
   环境变量 `LICENSE_MAX_VALIDITY_DAYS`），超限 `B0510`；**永久授权须
   `expiresAt` 为空且 `permanentConfirmed=true` 显式确认**，响应 warnings 明示。
   离线真吊销做不到，短周期把已分发文件的风险窗口封顶，到期靠重签续期（新 seq）；
4. 配额值必须为正数或 `-1`；`fingerprints` 每项匹配 `^[0-9a-fA-F]{32}$`；
5. `licenseId` 留空时服务端生成 `<CODE>-XXXX-XXXX-<年>-<流水>`：`CODE` 为产品编码去非字母数字后大写、截 8 位（如 `bi` → `BI-7K2M-4XQ9-2026-0001`），流水**按产品独立**计数；
6. 私钥不可用 → `B0500`；闸门拒绝 → `B0510`（`fieldErrors` 指明字段）；编号撞库 → `B0512`。

> **撤销语义**：离线授权无法真正吊销——客户已拿到的文件在到期前仍可验签。撤销是签发端的**台账状态**：记录被标记、下载被拒、统计与筛选按「已撤销」归类，供对账与审计。

```json
// POST /api/licenses/verify 请求：{ "token": "KAMA-LICENSE-V1.…" }
// 响应 data：{ "valid": true, "payload": { /* Payload */ }, "summary": { "licenseId","edition","licensee","quotas","features","issuedAt","expiresAt","fingerprints","system" } }
// token 非法或验签失败 → 200 + { "valid": false, "reason": "签名校验失败" }
```

---

## 7. 密钥管理（领域）

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/key` | `key:read` | 密钥状态（不返回私钥内容，只返回公钥与指纹） |
| POST | `/api/key/rotate` | `key:rotate` | 生成或轮换密钥对；请求体必须 `{ "confirm": "REPLACE" }` |
| POST | `/api/key/encrypt` | `key:rotate` | 明文私钥原地口令加密；请求体必须 `{ "confirm": "ENCRYPT" }`，落审计 `key.encrypt` |

```json
// KeyStatusView
{ "algorithm": "ed25519", "keyPath": "./keys/ed25519.key", "pubPath": "./keys/ed25519.pub",
  "keyExists": true, "pubExists": true, "publicKey": "base64…", "fingerprint": "a1b2c3d4…",
  "kid": "a1b2c3d4…",
  "archivedPublicKeys": [{ "kid": "…", "publicKey": "base64…", "fingerprint": "…" }],
  "privateKeyEncrypted": true, "passphraseConfigured": true, "paired": true,
  "pairWarning": "", "encryptionWarning": "" }
```

> 轮换语义：**首次生成与轮换是同一端点**（密钥不存在时 `confirm` 亦必填，保持操作一致性）。
> 轮换前旧公钥自动归档到 `<公钥目录>/archive/<kid>.pub`（归档失败中止轮换），
> `GET /api/key` 的 `archivedPublicKeys` 供分发到各验签端附加公钥清单；
> 验签端登记新主公钥 + 归档旧公钥后，旧钥授权（V1 与旧钥 V2）在重叠期继续可验，
> 新签发用新钥 V2（kid 指向新钥）。复核验签（§6 verify）同样用当前+归档多钥尝试，
> summary 回 `kid`/`seq`/`keyFingerprint`（实际命中钥）。
>
> **私钥保管（决策 D7=A）**：口令只经环境变量 `LICENSE_KEY_PASSPHRASE` 注入
> （不落库、不打印、不进审计详情）。注入后轮换的新私钥以
> `KAMA-ENCRYPTED-KEY-V1` 格式口令加密落盘（PBKDF2-HMAC-SHA256 60 万次 +
> AES-256-GCM，0600）；存量明文私钥兼容加载，状态回 `privateKeyEncrypted=false` +
> `encryptionWarning` 告警，经 `POST /api/key/encrypt` 原地迁移（不留明文备份）。
> 加密私钥在无口令/错口令时加载失败、签发拒绝（`B0500`）。状态另回
> `passphraseConfigured`（只报是否注入）与公私钥配对检查 `paired`/`pairWarning`。
> 备份/恢复流程见 `docs/密钥备份与恢复.md`。

---

## 8. 用户管理（框架）

| 方法 | 路径 | 权限 |
| :--- | :--- | :--- |
| GET | `/api/users` | `system:user:list` |
| POST | `/api/users` | `system:user:create` |
| GET | `/api/users/{id}` | `system:user:list` |
| PUT | `/api/users/{id}` | `system:user:update` |
| DELETE | `/api/users/{id}` | `system:user:delete` |
| PUT | `/api/users/{id}/status` | `system:user:status` |
| PUT | `/api/users/{id}/password` | `system:user:resetPwd` |
| PUT | `/api/users/{id}/roles` | `system:user:assignRole` |

> 出参 `UserView.roles` 为**对象数组** `[{id, code, name}]`；`roleIds` 仅用于请求体。

---

## 9. 角色与权限（框架）

| 方法 | 路径 | 权限 |
| :--- | :--- | :--- |
| GET | `/api/roles` | `system:role:list` |
| POST | `/api/roles` | `system:role:create` |
| PUT | `/api/roles/{id}` | `system:role:update` |
| DELETE | `/api/roles/{id}` | `system:role:delete` |
| GET | `/api/roles/{id}/permissions` | `system:role:list` |
| PUT | `/api/roles/{id}/permissions` | `system:role:grant` |
| GET | `/api/roles/options` | 仅登录（下拉项 `[{id, code, name}]`） |
| GET | `/api/permissions/tree` | `system:permission:list` |

---

## 10. 审计（框架）

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/audit` | `system:audit:list` | 分页；Query：`keyword`、`action`、`username` |

领域动作常量：`license.sign`、`license.download`、`license.delete`、`license.revoke`、`license.restore`、
`key.rotate`、`key.encrypt`、`product.create`、`product.update`、`product.status`、`product.delete`、
`customer.create`、`customer.update`、`customer.delete`。前端 `AUDIT_LABEL` 同步中文名。

---

## 11. 偏好与系统设置（框架）

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| GET | `/api/preferences` | 登录 | 账号级外观偏好（跨设备同步） |
| PUT | `/api/preferences` | 登录 | 更新偏好（六字段旧客户端不清空新字段） |
| GET | `/api/features` | 登录 | 特性开关字典 |
| GET | `/api/settings` | 登录 | 系统设置（站点信息等） |
| PUT | `/api/settings` | `system:setting:update` | 更新系统设置 |

---

## 12. 权限编码全集与菜单

### 12.1 框架内置（由内核种子登记）

`dashboard`；`system:user:{list,create,update,delete,status,resetPwd,assignRole}`；
`system:role:{list,create,update,delete,grant}`；`system:permission:list`；`system:audit:list`；
`system:setting`、`system:setting:update`。

### 12.2 领域（由授权域模块 Seeds 登记）

| 目录 | 菜单 | 动作 |
| :--- | :--- | :--- |
| `product` | `product:list`（路由 `/products`） | `product:create`、`product:update`、`product:delete` |
| `customer` | `customer:list`（路由 `/customers`） | `customer:create`、`customer:update`、`customer:delete` |
| `license` | `license:list`（路由 `/licenses`） | `license:sign`、`license:download`、`license:delete`、`license:revoke` |
| `key` | `key:read`（路由 `/keys`） | `key:rotate` |

### 12.3 菜单与路由

| 菜单码 | 名称 | 路由 | 图标（chestnut `Icon` 名） | 排序 |
| :--- | :--- | :--- | :--- | :--- |
| `dashboard` | 工作台 | `/dashboard` | `home` | 框架内置 |
| `product` | 产品管理 | `/products` | `layers` | 10 |
| `customer` | 客户管理 | `/customers` | `users` | 20 |
| `license` | 授权管理 | `/licenses` | `license` | 30 |
| `key` | 密钥管理 | `/keys` | `key` | 40 |
| `system` | 系统管理 | —（目录） | `settings` | 框架内置 |

### 12.4 内置角色绑定

| 角色 | 领域权限 |
| :--- | :--- |
| `admin` | 全部 |
| `operator` | `product`、`product:list`；`customer`、`customer:{list,create,update}`；`license`、`license:{list,sign,download,revoke}`；`key`、`key:read` |
| `viewer` | `product`、`product:list`；`customer`、`customer:list`；`license`、`license:list`；`key`、`key:read` |

---

## 13. 内置种子

- 首启幂等写入产品 **`bi`（BI 大屏系统）**：注册文件来自 `internal/modules/license/seed/bi-license-registry.json`
  （与 `bi/server/internal/static/license-registry.json` 同源）。**只在不存在时插入**，用户在页面上替换过的注册文件不会被重启覆盖。
- 权限 / 菜单节点按 §12 幂等写入并绑定到内置角色（角色尚未初始化时跳过绑定，框架完成初始化后下次启动补绑）。

---

## 14. 静态资源与健康检查

- `GET /healthz` → 200（不受 `/api` 前缀约束，不鉴权）。
- 非 `/api` 的 GET 未命中静态文件时回退 `index.html`（SPA 托管）；`NoRoute` / `NoMethod` 统一返回 `A0400`「资源不存在」/ `A0405`（405）。
