# 前端开发计划文档

| 项目 | 内容 |
| --- | --- |
| 文档编号 | DOC-03 |
| 版本 | v2.0（框架化重写） |
| 日期 | 2026-09-24 |
| 上游 | [DOC-01 需求分析](./01-requirements.md) · 契约以 [DOC-04](./04-api-contract.md) 为准 · 视觉以 [DOC-05](../../docs/05-ued-spec.md) 为准 · 红线见 [../AGENTS.md](../AGENTS.md) |
| 模块路径 | `web/` |
| 变更摘要 | 自建 `router/`、`layouts/`、`pages/login/`、认证 store 与系统管理页已删除，HTTP 单例（`api/http.ts` 的 Axios 拦截器实现）与 `hooks/*` 收敛为框架的薄桥；业务页面、设计器与投放页保留，外壳改由 `@aluka/admin-web` 的 `<AdminApp />` 提供 |

---

## 1. 目标与范围

交付 DOC-01 §4.6、§4.7、§4.8 以及 RBAC / 数据源 / 数据集 / 大屏的完整管理界面：

1. **共享管理外壳**（`@aluka/admin-web`）：登录/SSO 回调、初始化向导、侧栏 + 多标签页、主题外观、
   个人中心、用户/角色/权限/审计/系统设置页面、认证 store 与 HTTP 单例；
2. **BI 业务页面**：工作台、大屏列表、数据源、数据集、模板、组合、资源、公告、部门、字典、平台设置（授权/地图/大屏默认）；
3. **绝对定位自由拖拽设计器**（自研内核，不引入 react-dnd / react-rnd / fabric）；
4. 组件物料库、数据集绑定与字段映射、批量取数、轮询刷新；
5. 预览与投放（四种适配模式 + 免登录投放通道）。

不在范围内（已登记顺延，见 [../AGENTS.md](../AGENTS.md) §6）：框架外壳的 i18n（外壳与系统页文案为中文）、
标签页关闭时的未保存确认、跨宿主空值占位统一（`-` → `—`）。

## 2. 技术栈（锁定版本，取自 `web/package.json`）

| 依赖 | 版本 | 用途 |
| --- | --- | --- |
| vite | ^6.4.3 | 构建与 dev server |
| @vitejs/plugin-react | ^4.7.0 | JSX / Fast Refresh |
| typescript | ~5.9.3 | `strict` 类型检查（`npm run typecheck` = `tsc --noEmit`） |
| react / react-dom | ^19.2.8 | 视图 |
| react-router-dom | ^6.30.6 | 路由（框架统一使用 `<BrowserRouter>`，**不是** data router） |
| @aluka/admin-web | `file:../../frontend/admin-web` | 共享管理外壳与内核（本地 `file:` 依赖） |
| chestnut | `file:../../frontend/chestnut` | 唯一 UI 组件库 |
| zustand | ^5.0.15 | 设计器状态、授权状态、外观偏好、脏页标记 |
| axios | ^1.20.0 | HTTP（唯一出口由框架维护，宿主经 `src/api/http.ts` 桥接） |
| echarts | ^5.6.0 | 图表（构建时单独分包） |
| tailwindcss | ^3.4.19 | 样式（经典 config + postcss + autoprefixer） |
| i18next / react-i18next | ^26.4.2 / ^17.0.13 | 业务页面中英双语 |
| leaflet / @types/leaflet | ^1.9.4 / ^1.9.22 | 天地图物料 |
| @uiw/react-codemirror（+ @codemirror/*） | ^4.25.11 | 数据集 SQL 与脚本编辑器 |
| vitest | ^3.2.4 | 纯函数单测与设计器内核单测 |

> 组件库策略：**基础控件一律取 `chestnut`**（按钮、表单、表格、弹窗、抽屉、树、分页、标签栏、`SplitPage` 元语等），
> **新控件必须先入 chestnut 再使用**；禁止自写 Tailwind 基础件，禁止 AntD/MUI。
> 迁移时删除的 `components/ui/`、`components/common/` 不再恢复。

## 3. 应用装配

### 3.1 入口 `src/main.tsx`

```tsx
setTokenStorageKey('bi.token');                    // 与既有部署一致，换键会让所有已登录浏览器掉线
setCollapseStorageKey('bi.sidebar.collapsed');
createRoot(container).render(
  <StrictMode>
    <BrowserRouter>      {/* 框架声明式路由；useBlocker 等 data router API 不可用 */}
      <App />
    </BrowserRouter>
  </StrictMode>,
);
```

样式引入顺序固定：`styles/tokens.css` → `styles/index.css`（后者用 `@import` 引 chestnut 的 `appearance.css`，
必须在 tokens 之后，否则 `[data-palette]` 的变量重定向会被 `[data-brand]` 规则盖掉）。
`index.html` 的内联首帧脚本已按 `localStorage['chestnut.theme']` 给 `<html>` 打好
`data-brand / data-mode / data-palette / data-radius / data-font / data-header-layout / data-tab-style / data-size`
与 `--h-header`，首帧即最终配色。

### 3.2 `src/App.tsx`：`<AdminApp />` 声明式装配

| 属性 | 传值 | 说明 |
| --- | --- | --- |
| `brand` | `{ title: 'BI 大屏系统' }` | 顶栏品牌 |
| `routes` | 见 §3.3 | 挂在外壳内的 BI 业务页面（权限码由各条声明） |
| `standaloneRoutes` | 见 §3.3 | 外壳之外：全屏设计器、预览、免登录投放、`/403`、`/404` |
| `shellGuard` | `<RequireLicense><UnsavedGuard />{shell}</RequireLicense>` | 授权门禁 + 脏页离开守卫（仅作用于登录后的管理端，不影响 `/login` 与 `/setup`） |
| `systemPages` | `user` / `role` / `permission` = BI 自有页面 | 覆盖框架默认页（保留部门树、部门列/筛选/表单与权限 CRUD） |
| `topbarExtra` | `<LanguageSwitch />` | 顶栏语言切换插槽（框架外壳不做 i18n） |
| `notFound` | `<NotFoundPage />` | 未命中路由兜底 |
| `defaultDbName` | `"bi"` | 初始化向导的单文件库默认名 |

`/login` 与 `/sso/callback` 在 `AdminApp` 之外由 BI 接管：
`src/pages/auth/LoginPage.tsx`（本地账号 fallback + SSO 入口）与 `src/pages/auth/SsoCallbackPage.tsx`
（ticket 一次性兑换，防 StrictMode 重复兑换）。框架自带的向导 `/setup`、个人中心 `/profile`、
系统设置 `/system/setting`、审计 `/system/audit` 与用户/角色/权限（被覆盖）仍由框架路由承载。

### 3.3 路由表

**框架内置路由**（`@aluka/admin-web` 的 `AdminApp`）：`/`（重定向到首页菜单）、`/profile`、`/system/setting`、
`/system/user`、`/system/role`、`/system/permission`、`/system/audit`、`/login`、`/setup`、`/sso/callback`。

**BI 业务路由（`routes`，挂在外壳内，均懒加载）**：

| 路径 | 页面 | 权限码 |
| --- | --- | --- |
| `/dashboard` | `pages/dashboard` | `dashboard` |
| `/bi/screen` | `pages/bi/screen-list` | `bi:screen:list` |
| `/bi/template` | `pages/bi/template` | `bi:template:list` |
| `/bi/composite` | `pages/bi/composite` | `bi:composite:list` |
| `/bi/asset` | `pages/bi/asset` | `bi:asset:list` |
| `/bi/announce` | `pages/bi/announce` | `bi:announce:list` |
| `/bi/datasource` | `pages/bi/datasource` | `bi:datasource:list` |
| `/bi/dataset`、`/bi/dataset/:id` | `pages/bi/dataset`、`dataset-edit` | `bi:dataset:list` |
| `/system/dept` | `pages/system/dept` | `system:dept:list` |
| `/system/dict` | `pages/system/dict` | `system:dict:list` |
| `/system/platform` | `pages/system/platform` | `system:platform` |

**独立路由（`standaloneRoutes`，不套外壳）**：

| 路径 | 页面 | 权限/匿名 |
| --- | --- | --- |
| `/bi/screen/:id/design` | `pages/bi/designer` | `bi:screen:design`（全屏像素级画布） |
| `/screen/:id/preview` | `pages/bi/screen-view`（`mode="preview"`） | `bi:screen:view` |
| `/screen/:id/view` | `pages/bi/screen-view`（`mode="view"`）+ `ScreenViewGate` | URL 带非空投放 `token` → **完全匿名**（身份由投放令牌自证）；不带 token → 登录 + `bi:screen:view`（旧链路口径不变） |
| `/403`、`/404` | `pages/error/*` | 免 |

实现要点：

- 菜单**不硬编码**，由 `/api/auth/menus` 驱动（标题来自后端 `sys_permission.name`，图标由框架按 `icon` 标识映射）；
- 页面级权限用路由声明的 `perm`，框架 `RequireAuth` 负责校验：未登录跳 `/login?redirect=…`，
  **权限不足时渲染内联提示**（"当前账号没有该页面的访问权限，请联系管理员分配"）而不是跳转；
  `/403`、`/404` 是 BI 声明的独立页面（供直接访问或显式重定向使用）；
  组件内判断只走 `usePermission()` + `PERM` 常量，**禁止按角色名分支**；
- 懒加载统一经 `page()` 助手包 `<Suspense fallback={<GlobalLoading />}>`。

### 3.4 守卫与宿主组件

| 文件 | 职责 |
| --- | --- |
| `components/auth/RequireLicense.tsx` | 授权门禁：读 `store/license`（`GET /api/license`）；未激活时把管理端重定向到 `/system/platform`（该路径自身不受门禁限制，否则会自我循环） |
| `components/biz/UnsavedGuard.tsx` | 脏页离开守卫：捕获阶段的链接点击拦截 + `beforeunload`。**不使用 `useBlocker`**（框架是 `BrowserRouter`）。标签页关闭确认需框架在 `PageTabs` 提供钩子（顺延项） |
| `components/biz/LanguageSwitch.tsx` | 顶栏语言切换（`changeAppLanguage` 三处联动：i18next / chestnut locale / `<html lang>`） |
| `components/biz/QuotaHint.tsx` | 列表裁剪提示「已按授权上限显示前 N 条」 |
| `components/biz/GlobalLoading.tsx` | 路由级与授权检查期的加载骨架 |

### 3.5 与框架的薄桥（零改造迁移产物，禁止加逻辑）

| 宿主文件 | 再导出内容 |
| --- | --- |
| `api/http.ts` | `http` / `request` / `ApiError` / `NETWORK_ERROR` / `addAuthFreePaths`，并登记免登录路径 `addAuthFreePaths('/publish/screens/')`（投放通道不被 401 拦截器误判） |
| `store/auth.ts` | `useAuthStore` / `bootstrapAuth` / `PERM_WILDCARD`（+ 类型） |
| `hooks/usePermission.ts` | `usePermission` / `hasPermission` |
| `hooks/useRequest.ts` | `useRequest` |
| `hooks/useDebounce.ts`、`hooks/useLatest.ts` | 同名 Hook |

## 4. 目录结构

```
web/src/
├── main.tsx  App.tsx                 # 入口（BrowserRouter + 存储键）与声明式装配
├── api/                              # 业务接口：screen datasource dataset template composite asset announcement
│   │                                 #          dept dict license map setting dashboard sso user role permission
│   └── http.ts  index.ts             # 框架薄桥（含免登录路径登记）+ 业务桶导出
├── components/
│   ├── auth/RequireLicense.tsx
│   └── biz/                          # UnsavedGuard LanguageSwitch GlobalLoading QuotaHint AssetSelect ScriptEditor Placeholder
├── editor/                           # ★ 设计器内核（与业务无关）
│   ├── Canvas.tsx                    #   画布：缩放、网格、参考线、框选、背景预设
│   ├── WidgetFrame.tsx               #   组件外框：拖拽、8 手柄缩放、选中态、右键菜单挂载
│   ├── WidgetPanel.tsx ConfigPanel.tsx ContextMenu.tsx
│   ├── geometry.ts                   #   纯函数：命中、吸附、对齐分布、坐标换算（单测目标）
│   ├── history.ts                    #   撤销重做（快照栈，batch 合并）
│   ├── useDragResize.ts              #   pointer 事件状态机（含单测）
│   ├── groups.ts keys.ts bgPresets.ts
│   └── *.test.ts                     #   geometry / history / groups / useDragResize / batchOperations / batchOperations 相关单测
├── widgets/                          # ★ 物料体系
│   ├── registry.tsx registry-core.tsx types.ts
│   ├── render/                       #   WidgetRenderer.tsx EChart.tsx（实例生命周期）
│   ├── adapters/                     #   toChartData.ts template.ts（QueryResult → 图表数据）
│   └── impl/<type>/                  #   每个物料一个目录：渲染 + 默认配置 + 面板
├── hooks/                            # useWidgetData useListQuery/listQuery useUnsavedChanges useLeaveConfirm useCountUp + 框架桥
├── pages/                            # dashboard/ bi/ system/ auth/ error/
├── store/                            # editor.ts license.ts settings.ts unsaved.ts auth.ts(桥)
├── types/                            # 与 DOC-04 逐字段对齐 + permission.ts（权限码唯一来源）
├── utils/                            # format.ts id.ts language.ts request-cache.ts（批量取数合并）
└── i18n/                             # index.ts + locales/{zh-CN,en-US}/{common,menu,errors,auth,dashboard,system,editor,widgets,bi}.json
```

已删除（**不要恢复**）：`router/{index.tsx,guards.tsx,menu.ts}`、`layouts/*`、`pages/login/*`、
`api/{auth,preference}.ts`、`utils/{appearance_sync,storage}.ts`、`types/{auth,preference}.ts`。
保留：`router/publishToken.ts`（投放令牌解析，含 `publishToken.test.ts`）。

## 5. 状态管理

| store | 内容 |
| --- | --- |
| `store/auth.ts` | **框架桥**：状态、令牌、用户、菜单、权限判定（`PERM_WILDCARD`）全部由 `@aluka/admin-web` 维护；令牌持久化在 `localStorage['bi.token']`，启动时重新拉取 `profile` / `menus`（不缓存权限，避免陈旧） |
| `store/license.ts` | 授权状态机（`idle → loading → valid/invalid`）、`check()` 调 `GET /api/license`；`RequireLicense` 与平台设置页共用 |
| `store/settings.ts` | 站点设置与**语言偏好**（本地持久化 + `changeAppLanguage` 联动） |
| `store/unsaved.ts` | 脏页标记（`dirty`），供 `UnsavedGuard` 与设计器/数据集编辑页登记 |
| `store/editor.ts` | 设计器核心状态（见 §7.4） |

## 6. API 层规范

- `api/http.ts` 是**唯一 axios 出口**（实现由框架提供）；页面与组件禁止直接 import axios、禁止拼 URL 字符串；
- `api/` **禁止 import `store/`、`router/`**，保持纯请求函数；
- 每个业务域一个文件，导出动词开头的具名函数，参数与返回类型来自 `types/*`（与 DOC-04 逐字段对齐）；
- 免登录投放通道注册在 `http.ts`：`addAuthFreePaths('/publish/screens/')`——命中这些前缀时框架不注入令牌，
  也不会因 401 清登录态或跳登录页；
- 工作台只调一次 `GET /api/dashboard`（`api/dashboard.ts`），服务端已合并框架字段与各模块贡献，
  `stats` 键**可能缺席**，消费方按 `—` 展示，不得当 0。

## 7. 设计器内核规格

### 7.1 坐标与缩放（R5 风险的根治点）

```
displayScale = containerWidth / screen.width   （fitWindow=true 时取 min(宽比, 高比)）
逻辑坐标 ←→ 屏幕坐标： screenPoint = (logicPoint - canvasOrigin) * displayScale
                        logicPoint = screenPoint / displayScale + canvasOrigin
```

- 画布根元素：`width: screen.width px; height: screen.height px; transform: scale(displayScale); transformOrigin: top left;`
- 组件绝对定位在**未缩放**坐标系内（`left/top/width/height`），组件内部**不需要**处理缩放；
  ECharts 拿到的是逻辑像素尺寸，缩放由 CSS 完成 → 4K 下文字与线条同步放大；
- 所有 pointer 计算必须除以 `displayScale` 回到逻辑坐标，**任何地方不得混用**。
  `geometry.ts` 是唯一实现处，且为纯函数（`toLogical` / `applyMove` / `hitTest` / `computeSnap` / `alignTo` / `distribute`）。

### 7.2 拖拽状态机（`useDragResize.ts`）

```
idle ──pointerdown(选中框内)──> dragging(moving)
idle ──pointerdown(手柄)──────> dragging(resizing, handle)
idle ──pointerdown(空白)──────> marquee
dragging ──pointermove─────────> 更新 preview rect（RAF 节流）+ snap 参考线
dragging ──pointerup───────────> commit 到 store（一次 history） → idle
```

- 用 **window 级 `pointermove` / `pointerup` 监听**防快速拖动丢事件（`useDragResize` 的既定取舍，
  不依赖 `setPointerCapture`）；`pointercancel` 与窗口失焦回滚到起始 rect；
- 多选拖动以 `selectedIds` 的公共 rect 为基准整体平移，锁定组件跳过；
- 从物料面板拖入：面板项 `draggable=false`，自行监听 pointer 事件实现跨元素拖拽，
  落点 = 指针位置 − 组件默认尺寸一半，并 clamp 到画布内。

### 7.3 吸附与对齐（`geometry.computeSnap`）

- 候选线：画布 `0 / w/2 / w` 与其他组件（排除自身与被锁定者）的 `left / centerX / right / top / centerY / bottom`；
- 移动与缩放均检测，阈值 `8 / displayScale` 逻辑像素；
- 返回 `offset` + `lines[]`（渲染为绝对定位的 1px 参考线）；
- 优先级：就近取最小偏差，水平/垂直独立计算，允许同时命中；`Alt` 临时关闭吸附；
  网格开启且未命中吸附时按 10px 取整。

### 7.4 `store/editor.ts`（设计器核心状态）

```ts
interface EditorState {
  screenId: number | null;
  screen: ScreenMeta | null;            // 画布属性
  widgets: Widget[];                    // 有序：数组顺序即 z 的规范化顺序
  selectedIds: string[];
  hoverId: string | null;
  scale: number;                        // 显示缩放比（0.25~2）
  fitWindow: boolean; showGrid: boolean; snapEnabled: boolean;
  dirty: boolean;
  history: HistoryStack<Widget[]>;      // 只记录 widgets + screen 两段
  dataCache: Record<string, QueryResult | { error: string }>;  // key = widgetKey
  // load / addWidget / updateWidget / moveSelected / resizeSelected / removeSelected / duplicateSelected
  // select / reorder / align / distribute / setScreen / beginBatch / endBatch / undo / redo / snapshot
}
```

**关键约定**：

- 组件 id 一律 `string`：后端 number 在 `load()` 时转字符串并保留 `serverId`；保存时 `id?` 有值即更新，
  否则以 `tempId` 新建（对应 DOC-04 §3.8），响应回填 `tempId → id` 映射避免重复创建；
- 拖拽/缩放过程中**不写 history、不逐帧置 dirty**：`useDragResize` 用局部 state 渲染预览框，`pointerup` 一次性提交；
- `updateWidget` 的 `option` 深合并（`mergeOption`），避免面板回填覆盖无关键；
- 连续输入（面板打字）用 `beginBatch()` / `endBatch()` 合并为一步 history；
- `dirty` 在任意变更后置 `true`，保存成功/加载完成置 `false`，由 `store/unsaved` + `UnsavedGuard` 承担离开确认。

### 7.5 快捷键（`keys.ts`）

| 键 | 行为 |
| --- | --- |
| `Delete` / `Backspace` | 删除选中（锁定组件自动跳过，无可删项时不动） |
| `Ctrl/⌘+Z` / `Ctrl/⌘+Shift+Z` | 撤销 / 重做 |
| `Ctrl/⌘+X` | 剪切 |
| `Ctrl/⌘+C` `Ctrl/⌘+V` / `Ctrl/⌘+D` | 复制 / 粘贴（偏移 20,20）/ 快速复制 |
| `Ctrl/⌘+G` / `Ctrl/⌘+Shift+G` | 编组（≥2 个选中组件共享 groupId）/ 取消编组 |
| 方向键 / `Shift+方向键` | 移动 1 / 10 px |
| `Ctrl/⌘+A` | 全选未锁定组件 |
| `Ctrl/⌘+S` | 保存（**输入框内也生效**） |
| `Esc` | 取消选中 / 退出框选 |
| `[` `]` | 下移 / 上移一层 |

输入框（`input` / `textarea` / `select` / `[contenteditable]`）聚焦时**跳过**除 `Ctrl+S` 外的全部快捷键。

### 7.6 保存与加载

- 加载：`GET /api/screens/{id}` → `store.load()` → 对 `kind=dataset` 的组件发起一次批量取数；
- 保存：`Ctrl+S` → `snapshot()` → `PUT /api/screens/{id}`（画布属性，仅在变化时）+ `PUT /api/screens/{id}/widgets`（全量），
  两请求串行，任一失败提示并保留 dirty；
- 大屏导出/导入与模板派生走 `api/screen.ts` / `api/template.ts`，创建类端点受配额门禁（见 DOC-02 §5.8）。

## 8. 物料体系与取数

### 8.1 注册表

```ts
export interface WidgetDef {
  type: WidgetType;
  label: string;                                     // 物料面板显示名
  icon: string;                                      // 面板图标名
  group: 'chart' | 'text' | 'table' | 'decor' | 'media' | 'logic';
  isVisual?: boolean;                                // 非可视组件（如 timer）设计态呈徽章，运行态无 DOM
  ownTitle?: boolean;                                // 组件自带标题系统（跳过渲染器通用标题条）
  supportedEvents?: WidgetEventType[];
  size: { w: number; h: number };                    // 新拖入的默认尺寸（逻辑像素）
  slots: SlotDef[];                                  // 数据槽位：{ key: keyof WidgetMapping, control: 'single'|'multi', label }
  defaults(): { option: WidgetOption; dataConfig: DataConfig };
  Render: (props: WidgetRenderProps) => ReactNode;   // { widget, data: ChartData, loading, error?, result?, theme }
  Config?: (props: WidgetConfigProps) => ReactNode;  // { widget, onChange, onDataConfigChange, onRectChange }
}
```

- 配置面板的"数据"页签由 `slots` 自动生成（数据集选择器 + 每个 slot 的列下拉，列来自 `dataset.fields`），
  样式页签由各物料 `Config` 提供，高级配置由通用 JSON 编辑器兜底；
- 渲染入参的 `data` 已归一化为 `ChartData`（`series` / `items` / `stat` / `table` / `map` / `heat` / `point` / `none`），
  dataset 取数经 `toChartData` 归一，static 载荷与之一同构；组件取色走 `charts/theme`，**禁止硬编码颜色**；
- `registry-core.tsx` 维护注册表（不 import 任何组件实现，避免 `registry → 物料 → editor → registry` 循环依赖），
  `registry.tsx` 是唯一注册入口；**新增物料 = 新建 `impl/<type>/` 目录 + 注册一行**（步骤见 [../AGENTS.md](../AGENTS.md) §4.6）；
- 内置物料覆盖图表（折线/柱状/饼图/仪表盘/雷达/散点/漏斗/热力/旭日/矩形树/组合）、
  文本与指标（文本/富文本/指标卡/时钟/倒计时/时间选择）、表格、媒体（图片/视频/iframe/天地图/图标）、
  装饰与边框容器、数据集型与事件管道物料。

### 8.2 取数与刷新

```
useWidgetData(widgets)  →  按 (datasetId + JSON(params) + mapping?) 去重
                        →  POST /api/datasets/query/batch
                        →  写入 store.dataCache[key]
                        →  各组件从 dataCache 读取
```

- 相同数据集 + 相同参数的多个组件**共享同一份结果**（R4）；`utils/request-cache.ts` 负责 key 稳定序列化与去重；
- 轮询：按最小公约间隔驱动，`document.hidden` 时暂停，`visibilitychange` 恢复时立即刷新一次；
- 加载中显示骨架，失败显示错误占位（含 message + 重试），不影响其他组件。

### 8.3 ECharts 封装

- `useRef` 持有实例，挂载创建、卸载 `dispose`；`option` 结构未变（`isSameOption`）时**跳过** `setOption`，
  否则 `setOption(next, { notMerge: false, replaceMerge: ['series'], lazyUpdate: true })`
  （结构性变化由物料传 `replaceMerge` / `notMerge` 覆盖）；
- 尺寸变化用 `ResizeObserver`（设计器缩放由 CSS transform 承担，RO 观察到的是逻辑尺寸，不会抖动）；
- 按需注册精简版 `echarts/core` + 所用图表类型与组件（`LineChart/BarChart/PieChart/GaugeChart/FunnelChart/RadarChart/ScatterChart/TreemapChart/SunburstChart/HeatmapChart` + Grid/Legend/Title/Tooltip/Radar/DataZoom/VisualMap + CanvasRenderer，新增类型时在 `EChart.tsx` 补一行），控制包体（FR-WEB-05）。

## 9. 工程配置

### 9.1 `vite.config.ts`

```ts
import { viteOptimizeDeps } from '../../frontend/admin-web/vite-preset.js';

export default defineConfig({
  optimizeDeps: viteOptimizeDeps(),        // 排除两个 file: 本地库的预打包，dev 直读 node_modules/<pkg>/dist
  server:  { port: 5181, host: '127.0.0.1', proxy: { '/api': { target: 'http://127.0.0.1:8099', changeOrigin: true } } },
  preview: { port: 4181, host: '127.0.0.1', proxy: { '/api': { target: 'http://127.0.0.1:8099', changeOrigin: true } } },
  build: {
    outDir: '../server/internal/static/dist',   // 直接产出到 Go 内嵌目录
    emptyOutDir: true,                          // outDir 在项目根之外，必须显式清空，防旧哈希残留
    sourcemap: false, chunkSizeWarningLimit: 800,
    rollupOptions: { output: { manualChunks: /* 只切 echarts/zrender */ } },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
          testTimeout: 15_000, server: { deps: { inline: ['chestnut', '@aluka/admin-web'] } } },
});
```

> **不要在 `manualChunks` 里单独切 react-router / zustand / axios**：框架包与这些库互相引用，
> 拆成不同 chunk 会形成 chunk 环，入口先求值到 react-router 时 React 尚未初始化
> （`createContext of undefined`），表现为**整页白屏**。只切 `echarts`/`zrender` 是实测安全的分包边界。

### 9.2 `tailwind.config.js`

`content` 用 `tailwindContent()`（`../../frontend/admin-web/vite-preset.js`）——一次覆盖宿主 glob、
`chestnut` 与 `@aluka/admin-web` 三条源码路径。**两个框架库只出 JS 不出 CSS**，样式全靠扫源码生成工具类：
漏扫不报错，只是丢类（表现为"类挂上了、样式没有"）。颜色/圆角/阴影等一律映射 `tokens.css` 的语义变量，
禁止在配置里写裸色值。

### 9.3 `index.html` 与 `src/styles/index.css`

- `index.html` 的内联首帧脚本是 `effectiveMode()` 的**第二实现**，必须与 chestnut 的 `theme.ts` 逐条对齐：
  `auto` 只跟随系统偏好、所有维度白名单校验后才落 `data-*`、`color-scheme` 只接受 `light`/`dark`
  （写 `eye` 是非法值会被浏览器忽略）、`--h-header` 限制在 44–80px；
- `src/styles/index.css` 首个 `@import` 引 chestnut 的 `appearance.css`（变量层），并定义 `.scrollbar-none`
  （`TabBar`/`PageTabs` 的横向溢出靠它隐藏滚动条，WebKit 需要宿主提供这条规则，漏了会露出滚动条把标签条撑高）；
- `src/styles/tokens.css` 是 `bi/scripts/gen-tokens.mjs` 的生成物，**禁止手改**；改色值先改脚本再重跑。

### 9.4 本地库依赖（最容易踩的一步）

`chestnut` 与 `@aluka/admin-web` 都是 `file:` 依赖，`.npmrc` 的 `install-links=true` 会把它们**复制**进
`node_modules`。因此**重建了 `frontend/chestnut` 或 `frontend/admin-web` 之后，必须在 `bi/web` 重装副本**：

```bash
cd web
rm -rf node_modules/chestnut node_modules/@aluka/admin-web && npm i
```

否则 `tsc --noEmit` 会报 `Module '"chestnut"' has no exported member '...'`（本机副本是旧的）。

### 9.5 国际化

- 命名空间：`common / menu / errors / auth / dashboard / system / editor / widgets / bi`，中英双语静态打包，
  `zh-CN` 为默认与回退语言，`nsSeparator` 关闭（权限码 `bi:screen:list` 含冒号）；
- **覆盖范围只到 BI 业务页面**：框架外壳、系统管理页与菜单标题为中文（框架不做 i18n）；
- 语言切换入口 `LanguageSwitch`（顶栏插槽），`changeAppLanguage` 联动 i18next / chestnut locale / `<html lang>`。

## 10. 视觉规范

**唯一依据是仓库级 [docs/05-ued-spec.md](../../docs/05-ued-spec.md)（DOC-05）**，本文件不复述细则。前端落地要求：

- 只用语义 token（Tailwind 已映射 `bg-surface` / `text-ink-2` / `border-line` 等）；禁止裸色值、
  `text-gray-*`、`rounded-2xl`、`bg-gradient-*`、`backdrop-blur`、`hover:scale-*`、emoji 图标；
- 卡片无阴影仅 1px 边框；表格行高 40px；控件高 32px、label 在控件上方；间距只用 4 的倍数；
- 分栏走 `SplitPage`/`SplitPane` 元语；表格操作列走 `RowActions`（≤3 条 + "更多 ▼"，危险项最后）；
- **大屏（画布）是独立的深色视觉**，写在 `editor/` 内部，禁止污染全局 `index.css`；
  物料配色取自 DOC-05 的大屏色板，不与管理端语义 token 混用；
- 提测前跑 DOC-05 §15.2 的 grep 自检（裸色值 / 大圆角 / 渐变 / emoji / 默认色板别名命中数必须为 0）。

## 11. 测试

| 目标 | 用例 |
| --- | --- |
| `editor/geometry` | 坐标换算（scale≠1）、命中检测、吸附阈值、对齐/分布结果、clamp 边界 |
| `editor/history` | 连续 commit 后 undo 顺序、batch 合并、栈深度裁剪 |
| `editor/groups` / `batchOperations` / `useDragResize` | 分组、批量操作、拖拽状态机 |
| `widgets/adapters/toChartData` / `template` | 各图表类型的正常/缺列/空行；模板快照转换 |
| `widgets/impl/*` | 物料默认配置、扩展项（`heatCharts` / `newCharts` / `combo` / `extendedOptions` / `gauge` / `video` / `time`） |
| `utils/request-cache`、`utils/format`、`types/*`、`router/publishToken`、`announcement` | 去重与 key 稳定、格式化、类型守卫、投放令牌解析 |

```bash
cd web && npm run typecheck && npm run test && npm run build   # 类型 / 单测（30 文件 269 用例）/ 构建
cd web && npm run build && npm run e2e                          # 真机 Chrome 18 项断言
```

`npm run e2e`（`scripts/e2e-page-tabs.mjs`）覆盖：标签常驻与激活态、列表页筛选写 URL query 且切签复原、
关闭非激活标签、刷新后标签重置、窄屏标签条不撑高且单签 ≤108px、配额裁剪提示，
以及 HTTP 级不变式（无授权时 `/api/screens` 回 `B0520`、`/api/auth/*` 与 `/api/publish/*` 白名单可达、
投放通道无需 JWT）。脚本自建临时 SQLite 库、自签 Ed25519 授权，**不碰开发者本地库**；
环境变量 `BI_E2E_PORT`（默认 18080）、`BI_E2E_CHROME`、`BI_E2E_KEEP=1`。

## 12. 完成定义（前端 DoD）

1. `npm run typecheck` 零诊断、`npm run test` 全绿、`npm run build` 通过；
2. `npm run e2e` 18/18 通过（涉及外壳/标签/门禁的改动为必跑项）；
3. 设计器：30 个组件下拖拽无明显掉帧；保存重载后位置/尺寸/配置零漂移；
4. 投放页：1366×768 与 3840×2160 均无滚动条与变形；
5. 无 `any` 逃逸、无组件内直接 axios、无硬编码角色名判断、无自建外壳残留；
6. 授权门禁与配额裁剪实测可用（未授权被拦到平台设置页；列表提示"已按授权上限显示前 N 条"）；
7. 视觉自检（DOC-05 §15.2）命中数为 0；改动过 `chestnut`/`admin-web` 时已在 `bi/web` 重装本地副本。
