# @aluka/admin-web

Aluka Cloud 全栈通用前端管理框架。

基于 React 19 + TypeScript + Vite + Tailwind CSS 构建，严格遵循 DOC-05 UED 规范（克制、高密、可信、圆角 ≤ 8px、无裸色值），专为各业务子系统与新系统提供开箱即用的后台管理基座。

---

## 核心特性

- **开箱即用声明式 `<AdminApp />`**：提供一站式管理后台入口，内置初始化向导（Setup）、登录页（Login）、个人中心（Profile）、全局系统设置（Setting）、修改密码模态框（Password Modal）以及 RBAC 4 大管理页面（用户、角色、权限字典、审计日志）。
- **统一 HTTP 客户端与无感双令牌刷新**：集成 Axios 实例，内置请求拦截（注入 `Authorization: Bearer <token>`、`X-Trace-Id`）、统一响应解包、网络错误与 401 自动排队静默刷新（`RefreshQueue` 并发防抖）。
- **5 种形态多标签页（PageTabs）**：支持 `chrome`（经典梯形标签）、`card`（卡片式）、`capsule`（胶囊）、`underline`（下划线）、`flat`（扁平）5 种样式，完美支持右键菜单（关闭当前/其他/全部/左侧/右侧）。
- **三维内边距（UnifiedPadding）与全外观配置**：支持主题色、圆角档位、紧凑/默认/宽松模式，并与 `frontend/chestnut` 组件库无缝同步。
- **首帧防闪烁（First Frame Anti-Flicker）**：提供 `getFirstFrameScript()`，可内嵌至宿主 `index.html` 的 `<head>`，在 React 首帧渲染前秒级预置 `data-theme`、`data-radius`、`data-padding` 等属性，杜绝白屏闪烁。
- **权限门禁与组件化扩展**：提供 `usePermission` Hook 与 `<AuthGate />` 组件，支持按权限编码精确控制按钮与视图展示；支持业务注入扩展路由与侧边栏菜单。
- **通用 OIDC Relying Party**：登录页自动发现后端身份源，跳转只使用后端提供的 `loginUrl`；一次性 ticket 在公开 `/sso/callback` 中兑换为现有本地 JWT，token 不进入 URL。

---

## 快速上手

### 1. 消费依赖

在业务子系统的 `package.json` 中引用：

```json
{
  "dependencies": {
    "chestnut": "file:../../frontend/chestnut",
    "@aluka/admin-web": "file:../../frontend/admin-web"
  }
}
```

### 2. 挂载 `<AdminApp />`

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import { AdminApp } from '@aluka/admin-web';
import { MyCustomDashboard } from './pages/Dashboard';
import { MyCustomUserPage } from './pages/User';
import { MyCustomPermissionPage } from './pages/Permission';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AdminApp
      brand={{
        name: '运维服务治理中心',
        shortName: 'OPS',
        logo: '/logo.svg'
      }}
      routes={[
        {
          path: '/dashboard',
          element: <MyCustomDashboard />,
          title: '仪表盘'
        }
      ]}
      systemPages={{
        user: <MyCustomUserPage />,
        permission: <MyCustomPermissionPage />
      }}
      defaultPath="/dashboard"
    />
  </React.StrictMode>
);
```

#### 覆盖内置系统页

`AdminApp` 的 `systemPages` 属性可按系统页键传入 React 节点，目前支持 `user` 与 `permission`。
每个键均为可选：只传其中一个不会影响其他内置页的默认实现，不传 `systemPages` 时行为与原先完全一致。
覆盖只替换页面内容，框架仍在外层执行 `RequireAuth`，并分别校验 `PERM.USER_READ` 与
`PERM.PERMISSION_READ`，宿主不能借此绕过认证或权限守卫。`AdminSystemPageKey` 与
`AdminSystemPages` 类型可从包入口直接导入；新增系统页支持时只需扩展 `AdminSystemPageKey`
并在该映射中增加处理分支。

### 3. OIDC 统一身份登录

AdminWeb 会通过 `GET /api/auth/providers` 发现身份源。身份源可用时，登录页显示“统一身份登录”按钮；点击后浏览器只跳转后端返回的 `loginUrl`，并附带经过站内路径校验的 `redirect`。后端完成授权后跳回公开的 `/sso/callback?ticket=...`，页面用一次性 ticket 调用 `POST /api/auth/sso/exchange`，成功复用本地 token storage、profile 和 feature bootstrap。

ticket 兑换成功后 callback 会清理查询参数；失败页面提供“重试兑换”和“返回登录”。Provider 查询、OIDC start/callback/exchange 均不注入 Bearer，SSO 会话退出使用需要认证的 `POST /api/auth/sso/logout`。相关 API 可通过 `authApi` 或包入口的 `getAuthProviders`、`getSsoStartUrl`、`exchangeSsoTicket`、`ssoLogout` 使用，Provider / exchange 类型从 `@aluka/admin-web` 直接导入。

### 4. 首帧防白屏注入

在宿主工程的 `index.html` 中注入首帧脚本：

```html
<head>
  <script>
    (function() {
      try {
        var p = JSON.parse(localStorage.getItem('aluka_appearance_preferences') || '{}');
        var html = document.documentElement;
        if (p.theme) html.setAttribute('data-theme', p.theme);
        if (p.radius) html.setAttribute('data-radius', p.radius);
        if (p.contentPadding) html.setAttribute('data-padding', p.contentPadding);
      } catch (e) {}
    })();
  </script>
</head>
```

---

## 接入防错清单（必读）

以下每一条都来自真实故障。它们的共同特征是：**不报错，只静默失效**，等到用户点开页面才暴露。接入新宿主或升级框架时逐条核对。

### 1. 用框架预设接 Tailwind 与 Vite，不要手写

```js
// tailwind.config.js
import { tailwindContent } from '../../frontend/admin-web/vite-preset.js';
export default { content: tailwindContent(), /* … */ };
```

```ts
// vite.config.ts
import { viteOptimizeDeps } from '../../frontend/admin-web/vite-preset.js';
export default defineConfig({ optimizeDeps: viteOptimizeDeps(), /* … */ });
```

- `tailwindContent()` 保证扫描范围含 `chestnut` 与 `admin-web` 源码。两个框架库**只出 JS、不出 CSS**，样式全靠宿主扫源码生成工具类；漏扫不报错、只是丢类——曾导致初始化向导左栏因缺少 `.lg\:flex` 永久 `display:none`、表单容器因缺少限宽类铺满整屏。
- `viteOptimizeDeps()` 把两个本地库从预打包中排除。它们是被复制进 `node_modules` 的**安装时快照**，一旦被 vite 预打包，其内容变更不会使缓存失效（缓存键只含 lockfile 与 config），于是出现「重建了库、重启了 dev server，页面还是旧代码」。
- 改动 `tailwind.config.js` 或本预设后**必须重启 dev server**：Tailwind 的 `content` 在 PostCSS 初始化时只读一次。

### 2. 权限码必须与后端权限目录逐字一致

- 列表/查询类动作用 `:list`，页面级权限用其菜单码（如 `system:setting`）；后端**不存在** `*:read` 形态的码。
- 超管由后端返回 `["*"]`，前端按**通配**处理（`PERM_WILDCARD`），不要展开成本端静态码表——本端码表不可能包含宿主自定义业务码，展开会把超管挡在业务页外（历史故障：超管访问业务页被判"无访问权限"）。
- 判定逻辑只有 `useAuthStore.has` 一处实现，`usePermission()` 复用同一实现，避免两套语义分叉。

### 3. 接口路径以契约为准

历史故障：前端调 `/setup/init` 与 `/setup/db/test`，后端注册的是 `POST /setup` 与 `POST /setup/db-test`，整条初始化流程最后一步 404。

### 4. 出参形状以契约的响应示例为准

历史故障：`/api/users` 的 `roles` 是 `[{id, code, name}]` 对象数组，前端类型写成 `string[]` 并把对象直接渲染进 `<Tag>`，页面抛 `Objects are not valid as a React child`。契约里给出的字段名与形状，类型与渲染都要照它写；后端**不返回**的字段不要留在响应类型里（曾遗留 `roleIds`/`lastLoginTime`，导致编辑弹窗角色回显恒空）。

### 5. 一个动作只在一个位置出现

页头 `actions` 是页面主操作位（页头常驻可见），`footer` 槽位承载"底部操作栏**或**说明栏"。同一个动作不要两处都放（历史故障：系统设置页页头与页脚各有一颗「保存全部设置」）。

### 6. 尺寸与间距走 token，不要写死

页头内边距由 `--header-padding` 四向控制、顶栏高度由 `--h-header` 控制。写死高度会把主题设置"吞掉"（历史故障：主题里调「页头内边距」，页头上下间距纹丝不动，因为页头被 `h-16` 锁死）。

### 7. 改了框架库之后的生效链条

1. 在库目录构建：`cd frontend/admin-web && npm run build`；
2. 在宿主目录重装副本：`rm -rf node_modules/@aluka/admin-web && npm i`（`install-links=true` 的复制安装模式决定的）；
3. 刷新页面即可（已由 `viteOptimizeDeps()` 排除预打包，一般无需再清 `node_modules/.vite`）；
4. 若前端由 Go 单二进制托管，需重新打包（前端产物是编译期 embed 的）。

> 后端侧的同类自检（前端 API 路径 ∈ 后端路由表、前端权限码 ∈ 后端权限目录）由 `backend/pkg/adminserver/contract` 提供，宿主在 `go test` 里调用即可，见该包文档。

---

## 构建与类型检查

```bash
# 类型检查
npm run typecheck

# 生产环境构建（生成 dist/index.js、dist/index.cjs 与 .d.ts 声明文件）
npm run build
```
