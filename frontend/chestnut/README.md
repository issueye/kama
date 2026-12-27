# Chestnut UI · 栗子组件库

基于 **Aluka Cloud 设计体系**（`docs/05-ued-spec.md`）抽取封装的 React UI 组件库，作为独立前端组件项目，供仓库内全部 web 应用复用。

- **技术栈**：React 19 + TypeScript + Tailwind CSS 3 + Vite 6
- **运行时依赖**：仅 `countup.js`（CountNumber 底层），其余零依赖；`react` / `react-dom` 为 peerDependencies（>=18）
- **主题**：语义 CSS 变量驱动，三档模式（`data-mode`：浅色 / 深色 / 护眼暖米黄）× 三品牌色（`data-brand`：blue / orange / pink），与 BigBI token 完全同源

## 安装与使用

```bash
npm i chestnut
```

应用入口引入一次样式，然后直接使用组件：

```tsx
import 'chestnut/styles.css';
import { Button, Modal, toast, confirm, useTheme } from 'chestnut';

export default function Demo() {
  return (
    <>
      <Button variant="primary" icon="plus" onClick={() => toast.success('保存成功')}>
        新建
      </Button>
      <Button variant="danger" onClick={() => confirm({ title: '删除', content: '删除后不可恢复', danger: true })}>
        删除
      </Button>
    </>
  );
}
```

> 宿主应用若自己也在用 Tailwind 且采用同一套 token 映射，可以把本库 `src/` 加进自己的 `content` 扫描、跳过 `chestnut/styles.css`，避免重复产物（二选一）。

## 主题

主题只落在 `<html data-brand data-mode style="color-scheme">` 上，切换不重渲染 React 树：

```tsx
import { useTheme, setMode, setBrand, toggleMode, followSystem, MODES, ThemeSwitcher } from 'chestnut';

const { mode, brand } = useTheme(); // 组件内响应式读取
setMode('dark');                    // 显式选择 light / dark / eye（auto 关闭）
setBrand('orange');                 // 静水蓝 / 琥珀橙 / 蔷薇粉
toggleMode();                       // 按 MODES 顺序循环：浅 → 深 → 护眼 → 浅
followSystem(true);                 // 重新跟随系统 prefers-color-scheme

<ThemeSwitcher />                   // 现成的顶栏切换器（浅/深/护眼三段控件 + 品牌色下拉）
```

- 三档模式：`light` / `dark` / `eye`。**护眼是浅色系的第三档模式，不是叠加开关**，因此与明/暗互斥；它的暖中性阶（`--e-*`）与冷灰阶逐档等明度，语义映射与浅色模式一一对应。
- `auto`（跟随系统）**永远解析不出 `eye`** —— 系统没有"护眼"偏好，护眼只能是用户的显式选择；`effectiveMode()` 在 auto 下只会返回 `light` 或 `dark`。
- 主题持久化在 `localStorage['chestnut.theme']`，首次访问 auto 跟随系统。
- 切换明暗 / 品牌自带 180ms 过渡（`background-color / color / border-color`，`--ease-in-out`）：切换瞬间由库在 `<html>` 上挂 `.theme-transition`，约 200ms 后自动摘除，常态 hover 过渡不受影响；`prefers-reduced-motion` 下降为 0ms。动效参数见 `docs/05-ued-spec.md` §9.12、§11。
- 宿主应用如需首帧预着色（避免闪色），在入口 HTML 里同步设置 `data-mode` / `data-brand` 即可（参考 `playground/index.html`）；以 `applyTheme(state)` 做预着色不会带动效，带动效需显式传 `{ animate: true }`。
- `tokenColor(name)` 可读取当前生效 token 的原始色值（canvas / SVG 等拿不到工具类的场景）。
- `subscribeTheme(listener)` 供 ECharts 等图表在主题变化时重建 option，返回取消订阅函数。

## 组件清单

| 分类 | 组件 |
| --- | --- |
| 基础 | Button、IconButton、Icon（内置 96 个线性图标 + `ICON_NAMES`/`ICON_PATHS`）、Spinner、Skeleton、Tag、Badge、StatusDot、Tooltip、Dropdown、SectionCard、BrandLogo |
| 数据录入 | Field、Input、Textarea、NumberInput、Select、ComboInput、Checkbox、Radio、Switch、ColorInput、Segmented、Slider、DatePicker（日期 / 日期范围 / **日期时间 `showTime`**，零外部库）、IconPicker（**图标选择器**：搜索 + 网格，值即图标标识名） |
| 反馈与浮层 | Modal、Drawer、ConfirmModal、toast（命令式）、confirm（命令式）、EmptyState、ErrorState |
| 数据展示 | Table（泛型）、Pagination、Tabs、TabBar（**可关闭页签条**：溢出横向滚动、关闭落点交给调用方）、Tree、CountNumber |
| 页面骨架 | PageContainer（PageCard，传统页面容器：左侧标题+右侧按钮+主体+白底卡片+底色边距）、PageHeader、SearchBar + SearchField、ThemeSwitcher |
| 分栏布局 | SplitPage、SplitPane（宽度档位 `wide`/`medium`/`narrow`/`main`）、SplitToolbar、SplitBody —— 主从（左右）布局元语，规范见 `docs/05-ued-spec.md` §6.4 |
| 主题与工具 | useTheme、setBrand/setMode/toggleMode/followSystem、subscribeTheme、tokenColor、applyTheme、cn、useCountUp |
| 后台骨架 | SideMenu（**侧边栏导航**：展开 212px / 折叠 56px、多级菜单、当前项品牌条、折叠态浮层子菜单与图标提示）—— 规范见 `docs/05-ued-spec.md` §9.15 |
| 后台骨架 | PageTabs（**页面标签栏**：会话内已打开的菜单页面；首页常驻、最长前缀匹配、关闭其他/全部、每页记住自己的 query、窄屏收宽）+ 数据层 `useTabEntries` / `openTab` / `useTabTitle` / `useNarrowViewport` 等纯函数与命令式 API —— 规范见 `docs/05-ued-spec.md` §9.18 |

约定与 BigBI 一致：组件受控优先（值与回调由调用方持有）；`toast` / `confirm` 可在组件树之外直接调用；Modal / Drawer / Dropdown / Tooltip / SideMenu 折叠态浮层走 portal，属客户端组件（SSR 下不渲染浮层内容）。

## 本地开发

```bash
npm install
npm run dev          # 启动 playground 演示站（http://127.0.0.1:5175），组件改动即时热更
npm run build        # 类型检查 + 单测 + 库构建（dist/index.js|index.cjs|index.d.ts）+ chestnut.css
npm run build:demo   # 构建演示站静态页（dist-demo/）
npm run preview      # 预览演示站构建产物
npm run test         # vitest 单元测试（ColorInput / CountNumber 纯函数用例）
npm run smoke        # 冒烟测试：SSR 渲染 dist 导出组件 + CSS 产物断言
```

## 被应用消费时：改了组件库必须这么走

组件库以 `file:` 依赖被各应用消费，产物是 `dist/`（不是源码），**重建后应用不会自动看到新内容**，顺序必须是：

1. 在 `frontend/chestnut` 执行 `npm run build`（产出 `dist/index.js|cjs|d.ts` + `chestnut.css`）；
2. 在应用目录重新安装该依赖。注意：应用 `.npmrc` 里的 `install-links=true` 会把 `file:` 依赖**拷成真实目录**，
   而 npm 只按目录 mtime 判断是否重新拷贝——直接 `npm install` 常报 `up to date` 而不更新，
   需先删除再装：
   ```powershell
   Remove-Item node_modules\chestnut -Recurse -Force; npm install
   ```
3. 重启应用的 dev server。

**为什么第 3 步容易骗人（真实事故，已修复）**：真实目录形态的依赖**不会被 Vite 监听**，既不进依赖哈希、
也不触发重新预打包。若应用侧把该依赖配成 `optimizeDeps.exclude`，Vite 会以
`?v=<lockfile+config 哈希>` 直接下发该模块，响应头是 `max-age=31536000, immutable`——
指纹与内容无关，浏览器会把**一年期缓存里的旧模块**一直用下去，报
`does not provide an export named 'Xxx'`，此时**重启 dev server、普通刷新都无效**。
`bi/web` 曾因此在组件库新增导出后无法加载（`vite.config.ts` 已改为
`optimizeDeps.include: ['chestnut'] + force: true`，每次 dev 启动重新预打包，指纹随内容刷新）。
其余应用（base/cc/gw/ls/admin_template）的 `chestnut` 是 Junction 软链，Vite 按「链接依赖」处理、
不入预打包，因此不受影响；但若某次 `npm install` 把它们也装成真实目录，需要同样处理。

## 目录结构

```
frontend/chestnut/
├── src/
│   ├── index.ts            # 公共出口（唯一 API 门面）
│   ├── theme.ts            # 主题控制（零依赖实现，替代 BI 的 zustand store）
│   ├── components/         # 全部组件（Icon 与页面骨架件一并收编）
│   ├── hooks/useCountUp.ts
│   ├── utils/cn.ts
│   └── styles/
│       ├── tokens.css      # 设计 token（与 BigBI 同源，勿手改色值）
│       ├── base.css        # 最小基线（无 preflight，宿主可安全叠加）
│       └── index.css       # 样式入口 → dist/chestnut.css
├── playground/             # 演示站（模拟消费者 `import { } from 'chestnut'`）
├── scripts/smoke.mjs       # 发布产物冒烟测试
├── tailwind.config.js      # 语义 token → 工具类映射（与 BigBI DOC-05 §14.1 一致）
└── vite.config.ts          # 库构建（ESM + CJS + d.ts）
```

## 优化记录

### 2026-09-18 · 新增 PageTabs 页面标签栏（菜单页签的完整外壳）

`TabBar` 只是"可关闭的页签条"这一个控件；真正让标签栏成立的是外面那圈逻辑——从菜单树匹配路径、首页标签常驻、关掉激活标签后落到邻位、每页记住自己的 query、窄屏收宽、批量关闭。这套逻辑此前只长在 `bi/web/src/layouts/PageTabs.tsx` 里，另两个宿主（llm / ls）要就得整份抄。本次把它收编进组件库。

- **数据层独立成 `src/tabs.ts`**（不是塞进组件文件）：标签集合是**模块级单例**而非 React state，因为标签必须在**布局重挂载之间存活**——bi 的设计器/投放是无布局的全屏路由，会卸载整个管理端外壳，若标签是组件局部 state，用户开的一排标签进一次设计器就全没了。
- **零依赖**：不引 zustand（同 `theme.ts`，走 `useSyncExternalStore` + 订阅集合）。本库立库前提是运行时仅 `countup.js`，为一份数组状态引状态库不划算。
- **不引 react-router**：`pathname` / `search` / `onNavigate` 由宿主传入（同 `SideMenu` 的 `linkAs` 原则）。`onNavigate` 收到的是**拼好 query 的完整地址**，宿主直接 `navigate(to)` 即可。因此 `useTabTitle(pathname, title)` 需要显式的 pathname 入参。
- **脏页确认也靠注入**：`confirmLeave(proceed)` 接收"确认通过后要执行的动作"，不确认就不执行。关闭激活标签必须**先确认再删**——顺序反了的话，用户点「留下」时标签已经没了而页面还在（§9.18 的顺序陷阱）。"脏"的定义（全局 store / 局部 state）只有宿主知道，故不内建。
- **菜单模型归一化**为 `PageTabMenu{path,label,icon,children}`：bi / llm 的后端菜单树与 ls 的前端常量菜单都能一步转换，标签文案在宿主渲染时解析后传入 —— 语言切换后宿主重渲染即自动跟随，组件库不感知宿主的 i18n 方案。
- 同时收编 `useNarrowViewport`（`maxWidth` 是内联样式，CSS 媒体查询覆盖不了，只能按视口给数值）与 `NARROW_TAB_MAX_WIDTH`（108px）。

> **迁移口径**：宿主保留"菜单从哪来、文案怎么取词、脏页怎么确认"三件事，其余全部交给 `PageTabs`。bi 侧的 `store/tabs.ts`、`hooks/useTabTitle.ts`、`hooks/useNarrowViewport.ts` 随之删除（纯函数与单测整体迁入组件库，34 个用例）。

### 2026-09-10 · 新增 TabBar 标签栏（可关闭页签条）

后台"同时开着好几个对象"的场景（多张报表、多个配置页签）此前只能用 `Tabs` 凑：它没有关闭、也不处理溢出，条数一多就挤在一条上。新增 `TabBar` 承接这类需求，与 `Tabs` **并存**——`Tabs` 仍是页内切换的首选，`TabBar` 只负责"数量会增长、可关闭"的标签栏语义。

- **组件不持有状态，也不替调用方决定落点**：关闭只回调 `onClose(key)`；"关掉当前页签后该激活谁"由调用方定，常用算法导出为纯函数 `nextActiveTabKey(items, closedKey, activeKey)`（关的不是激活项则不动 → 右邻优先 → 无右邻取左邻 → 一个都不剩时返回 `''`）。既守住全库"受控优先"的约定，也让落点策略可单测。
- **关闭按钮是页签体的兄弟节点**，不是它的子节点：HTML 不允许 `<button>` 套 `<button>`，嵌进去还会让"点关闭"顺带触发一次切换（同 `Select` / `IconPicker` 的处理）。
- **溢出用横向滚动而不是换行**（换行会让条高随页签数量漂移），滚动条由新增的 `.scrollbar-none` 隐藏（Firefox 的 `scrollbar-width` 与 WebKit 伪元素两条缺一不可，少一条就漏出滚动条）；激活项变化后自动 `scrollIntoView({ inline: 'nearest' })`，深链进来时当前页签也在视野内。
- 关闭按钮显隐：激活项常显、非激活项 hover / `focus-within` 时显现；禁用项不给关闭能力。`onClose` 是关闭能力的**总开关**（不传 → 整条不渲染关闭按钮），`closable={false}` 用于只读态，`items[].closable` 按项覆盖。
- 激活项 `--bg-surface` + 2px 品牌下划线，与 §6.1 的当前项品牌条同一套视觉语言；单个页签最大宽度默认 `160px` 超出省略，避免长短标签把整条撑得疏密不均。
- 明确不做：多页签路由联动 / 页面缓存 / 拖拽重排 / 右键菜单（关闭其他、关闭全部），理由见 `docs/05-ued-spec.md` §17。

#### 真机核对后的修订：卡片式 + 三处实测缺陷

在宿主（`bi/web`）里逐像素核对时发现三个问题，一并把形态改成**卡片式**（与顶栏那排控件同一套语言）：

- **悬停会推动整排页签**：非激活项的关闭按钮用 `hidden group-hover:flex` 收起，悬停时该卡片突然变宽 **+20px**，后面所有页签一起右移（实测 `x 388→408`）。鼠标扫过时整排跳动，还会在指针下改变命中目标。改为**关闭按钮始终参与布局**，非激活时只降不透明度。
- **`absolute` 省空间会压住文字**：换成绝对定位后，关闭键直接叠在标签末尾（截图确认 ✕ 压在"数据源管理"的"理"上）。占位是唯一同时避免跳动与遮挡的写法。
- **`.scrollbar-none` 在宿主侧可能根本没进来**：`bi/web` 不引 `chestnut/styles.css`，而是用自己的 Tailwind 产物扫 `src/`——**组件库的样式类不会进它的包**。实测标签条上出现 11px 横向滚动条（`offsetHeight 40 / clientHeight 29`）。修复双管齐下：组件内联 `scrollbarWidth: 'none'` 自带兜底（任何宿主都成立），宿主侧再补 `.scrollbar-none` 规则给旧版 WebKit（同 `.theme-transition` 的同步约定）。
- **溢出侧渐隐**：滚动条藏起来后"后面还有页签"失去信号，用 `mask-image` 在溢出侧渐隐 24px（左端同理，随滚动位置切换）。
- **卡片式（形态变更）**：透明底 + 下划线改为 `--bg-surface` 底 + 1px 描边 + `rounded-md`，激活项 `--brand-subtle-bg` 底 + 品牌描边 + `--ink-brand`；非激活悬停只加深描边与文字，**不做整块反白**（会与当前页抢注意力）。同时取消页签分隔线：关闭键占位让每项右侧比左侧宽（左 10px / 右 14px），分隔线贴不居中，而"离散可点项"已由卡片描边与间距表达。

### 2026-09-10 · 新增 IconPicker，菜单图标改为"选"而不是"填"

权限（菜单）管理页的图标字段此前是一个普通文本输入：要改菜单图标，得先知道**图标标识名**
（后端 `icon` 字段存的就是这个名字），再去 `router/menu.ts` 的映射表里对着找。96 个内置图标，
这条路对人不成立。

- 触发器复用 `Input` 的 `CONTROL_BASE` 与尺寸档位，**外观与输入框完全一致** —— 表单里换掉一个文本输入不该改变行高与栅格对齐；右侧清除按钮与箭头是触发器的兄弟节点（不在 `<button>` 里嵌交互元素），与 `Select` 一致。
- 面板 portal 到 `body`（`--z-popover`）：选择器常在 Modal / Drawer 的表单里，就地渲染会被父容器 `overflow` 裁掉。
- 结构：`搜索框（展开即聚焦）` → `8 列 × 36px 图标网格（列内滚动，面板最高 320px）` → `页脚预览条`。搜索是大小写不敏感的子串匹配，`fold` 能命中 `menu-fold` / `menu-unfold`。
- **页脚预览条常驻**：优先显示鼠标悬停项、否则显示当前选中项，左为图标 + 等宽字体标识名，右为「共 N 个」。96 个单元各挂一行名字会让面板高度翻倍，用一条跟随悬停的预览条代替。
- **值仍是图标标识名**（空串表示未设置），不是 SVG 也不是上传的图片：落库契约不变，新增图标仍只需在 `Icon` 的 `PATHS` 里加一条，选择器与菜单渲染同时生效。
- 未设置时的兜底（目录 `folder` / 菜单 `menu`）**留在菜单渲染侧**，选择器不自己塞默认值——否则"未设置"与"显式选了该图标"就分不出来。
- 顺带把 `SideMenu` 里内联的 `useIsoLayoutEffect` 抽到 `src/hooks/`，两个浮层组件共用。

### 2026-09-10 · 侧边栏收编为 SideMenu，重点修折叠态

六个宿主（bi / ls / cc / admin_template / gw / base）各有一份 `Sidebar.tsx`，已分叉成 3 个版本（`202 / 151 / 84` 行，其中 4 份只差品牌名）。修一个缺陷要改 6 处，且折叠态存在功能性缺陷，因此收编进组件库。

- **折叠态二级菜单不可达（功能缺陷）**：原实现在折叠时仍给分组按钮挂 `onClick → setOpen`，但渲染条件是 `!collapsed && open`——点分组图标毫无反应，二级页面在折叠态下完全进不去。改为悬停/点击在图标右侧弹出 portal 浮层：含子项的弹子菜单面板，叶子项弹名称胶囊（即 tooltip 语义），两者共用一套机制，不叠两层浮层。
- **浮层必须 portal**：菜单列是 `overflow-y-auto`，按 CSS 规范一个轴不是 `visible` 时另一轴的 `visible` 会被算成 `auto`，就地渲染的浮层（以及纯 CSS 定位的 `Tooltip`）横向必然被裁掉。
- **折叠宽度回到规范值 `56px`**：规范 §6.1 早已写 `56px`，实现却是 `w-[60px]`；品牌区随之改 `justify-center`（`60px` 里 logo 28 + `px-4` 32 恰好铺满，缩到 `56px` 就溢出）。
- **当前项品牌条**（规范已写、实现缺失）：`--brand-subtle-bg` 底 + 左侧 `2px` 品牌条；折叠态下该标识**上移到持有当前页的一级分组**，否则图标列里看不出"我在哪"。
- **底部折叠按钮居中**：原 `justify-between` 在折叠态只有一个子元素，按钮被挤到左边，与上方居中的图标列不齐。
- **列表自带 `m-0 p-0 list-none`**：本库刻意不带 Tailwind preflight，宿主若没做全局 reset，浏览器 UA 的 `ul { padding-inline-start: 40px }` 与列表标记就会漏出来——两级嵌套正好多出 `80px` 缩进，把菜单文字挤成"数…"。
- 宿主侧只保留「菜单从哪来 + 多语言怎么取」，路由依赖通过 `linkAs` 注入（传 `NavLink` 即可），组件本身不引 `react-router`。

### 2026-09-10 · DatePicker 新增时分选择（showTime）

公告管理的「开始时间 / 结束时间」此前是原生 `<input type="datetime-local">`（`bi` 里最后一处手写控件），需要换成组件库控件；而原 `DatePicker` 只到「日」，因此先给组件库补上时分能力。

- `showTime`（**仅单日期模式**）：值格式变为 `'YYYY-MM-DD HH:mm'`；面板底部增加「时 / 分」两列滚动选择 + 「现在 / 确定」页脚；点选日期后**不自动收起**，便于连续调时分；每次展开自动把两列滚到选中项（否则默认停在 00 需手动长滚）。
- 新增导出 `formatDateTime` / `parseDateTime`；后者宽松接受 date-only 与 `T` 分隔，便于与 RFC3339 / `datetime-local` 的值互通。
- 范围模式（`range`）暂不支持时分：`showTime` 会被忽略（理由见 `docs/05-ued-spec.md` §17）。

### 2026-09-06 · transform 组装缺失（Switch 滑块错位根因）

base.css 的头部注释里写了 `--tw-translate-*/rotate-*/scale-*`，其中 `*/` 恰好组成**注释闭合符**，导致注释提前结束、后面整段 `*` 规则（border 基线 + 全部 `--tw-*` 变量初值）被 CSS 解析器吞掉。连锁后果：Tailwind 的 translate/rotate/skew/scale 工具类只设置变量、真正 `transform` 属性由各工具类自带组装串（引用这些变量），任一变量无初值则整条 transform 非法回退 `none`——Switch 滑块因此停在轨道下方压边、Tooltip 水平居中偏移、下拉箭头展开不旋转。

修复：修正注释措辞避免 `*/`，`*` 上补齐 `--tw-translate-x/y: 0`、`--tw-rotate: 0`、`--tw-skew-x/y: 0`、`--tw-scale-x/y: 1` 初值（与 Tailwind preflight 语义一致；transform 属性本身不能放在 `*` 上，否则会为所有元素创建 containing block，破坏 fixed portal 弹层定位）。

教训已写入本文件顶部注释：**CSS 注释里永远不要出现 `*/` 序列（包括「`xxx-*`/`yyy-*`」这类通配写法）**。

### 2026-09-06 · Switch 关闭态对比度

关闭态滑块（白底压浅灰轨道，sm 尺寸下尤甚）加 `border border-line-strong` 描边，滑块轮廓在小尺寸下清晰可辨；开启态保持白滑块压品牌蓝不变。另将演示站中两颗互为取反的联动开关替换为独立开关——联动取反虽是受控演示，但状态读起来像自相矛盾，容易被误判为渲染 BUG。

### 2026-09-06 · 显示 BUG 修复（替换元素基线）

`base.css` 补上 preflight 的替换元素规则（`img, svg, video, canvas { display: block; vertical-align: middle }`）。svg 缺省是 inline，会被父级 22px 行高撑出多余行盒：NumberInput 步进按钮因此从 13px 被撑到 24px、上下顶出输入框边界。修复后所有图标高度即盒子高度，按钮/表格/表单内的图标对齐恢复设计值。

### 2026-09-06 · 边框基线修复

`base.css` 补上 preflight 的边框基底（`border-width: 0; border-style: solid; border-color: border-default`）。此前 div 类元素上的 `border-b border-line`（Modal/Drawer 头底分隔线、Table 行线、卡片描边等）因缺省 `border-style: none` 而静默不渲染——表单控件因浏览器 UA 样式自带 solid 才幸免。此修复后全库边框按设计生效，宿主应用无需任何改动。

### 2026-09-06 · Select 自绘下拉

Select 不再基于原生 `<select>`，改为 portal 挂载的自绘 listbox（API 完全兼容）：

- 弹层不会被父容器 `overflow` 截断；贴触发器下方展开、空间不足向上翻转、钳制在视口内，挂载后按实测尺寸二次定位；
- 键盘完整可用：`↑` `↓` 循环移动（自动跳过禁用项）、`Home`/`End`、`Enter`/`Space` 选择、`Esc` 关闭、`Tab` 移走焦点并收起；
- 无障碍：触发器 `aria-haspopup="listbox"` + `aria-expanded`，弹层 `role="listbox"` + `aria-activedescendant`，选项 `aria-selected`/`aria-disabled`；
- `optLabel` 分组渲染为分组标题；`clearable` 清除按钮只清值不弹层；传 `name` 时渲染 hidden input，保持表单序列化兼容；
- 注意：自绘控件不参与原生约束校验，`required` 仅保留 aria 语义，校验请配合 `invalid` / `Field.error` 由调用方承担（与 BI 受控表单的既有实践一致）。

### 2026-09-06 · 交互质量专项

- **Select**：数值选项的 `onChange` 现在回传原始 number 类型（此前 DOM 回传字符串被 `as V` 强转，`value === 1` 判断会失效）；新增纯函数 `resolveSelectValue` 并配单测。
- **Dropdown**：层级从硬编码 `9999` 归入 token（`--z-popover`）；菜单入场动画生效（此前引用的 `animate-in fade-in` 属未安装的 tailwindcss-animate 插件，一直静默失效）；菜单挂载后按实测尺寸二次定位，长文案不再误判翻转。
- **Modal / Drawer**：新增焦点管理——打开时焦点移入弹窗、Tab/Shift+Tab 在弹窗内循环圈定、关闭后焦点还原到触发元素；补齐入场动画（`animate-modal-in` / `animate-drawer-in`）；Drawer 的 Esc 处理与 Modal 对齐（阻止叠层穿透）。
- **Tooltip**：悬停 150ms 延迟显示（键盘 focus 仍立即显示），卸载时清理定时器，扫过图标阵列不再闪烁。
- **useCountUp**：卸载时 `reset()` 停掉进行中的 rAF 动画，不再向已卸载节点写文本。
- **Tree**：`nodes` 异步装载（首帧空数组 → 数据到达）时自动补全展开，不再整棵树保持折叠。
- **NumberInput**：移除无意义的滚轮强制 blur（`type="text"` 下滚轮本不改值，blur 反而打断页面滚动）。
- **Icon**：`React.memo` 包裹，表格 / 树等大批量渲染场景跳过无效重渲染。

## 从 BigBI（bi/web）移植说明

- 组件源码来自 `bi/web/src/components/ui` 与 `components/common`，除导入路径适配外保持实现同源，便于双向同步。
- `store/theme.ts`（zustand）重写为 `src/theme.ts`（`useSyncExternalStore`），API 对齐：`useThemeStore` → `useTheme` + 独立 action 函数。
- **未收编**的组件：
  - `ScriptEditor`（依赖 CodeMirror 全家桶，属重依赖编辑器，后续可作为可选包加入）；
  - `AssetSelect`（耦合 `@/api/asset` 业务接口）；
  - `Placeholder`（BigBI 页面脚手架，无复用价值）。
- **宿主职责**：`chestnut.css` 刻意不含 preflight 与 body 排版，应用需自行设定 body 的字体（`var(--font-sans)`）、底色（`rgb(var(--bg-canvas))`）与文字色，参考 `playground/styles.css`。
- **已知修复**：BigBI 原 tailwind 配置缺少 8% / 15% 透明度刻度，`bg-ink/8`、`bg-brand/15`、`ring-brand/15` 会静默不出图（骨架屏因此透明）；本库已在 `tailwind.config.js` 的 `theme.extend.opacity` 补齐，建议上游同步。
