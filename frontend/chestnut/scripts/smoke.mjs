/**
 * 发布产物冒烟测试（npm run smoke）：验证 dist 里的 ESM 包真实可用。
 *
 * 1. SSR 渲染一批代表性组件（Button / Table / Modal / Icon / CountNumber 等），
 *    断言产物里导出的组件能产出预期 DOM（类名体系来自语义 token）；
 * 2. 断言 dist/chestnut.css 携带 token、明暗模式、品牌切换与关键工具类。
 *
 * 全部走 react-dom/server，不依赖浏览器；在 CI 与本地构建后均可直接执行。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  AppHeader,
  Badge,
  BRANDS,
  Button,
  ColorInput,
  CountNumber,
  DatePicker,
  EditableTable,
  EmptyState,
  ICON_NAMES,
  Icon,
  IconPicker,
  Input,
  MultiSelect,
  PageContainer,
  PageTabs,
  Pagination,
  Popconfirm,
  SectionCard,
  Segmented,
  Select,
  SideMenu,
  Skeleton,
  Slider,
  Spinner,
  SplitBody,
  SplitPage,
  SplitPane,
  SplitToolbar,
  StatCard,
  StatusDot,
  Switch,
  Table,
  TabBar,
  Tabs,
  Tag,
  clearTabs,
  cn,
  openTab,
  syncTabOwner,
} from '../dist/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

let failed = 0;
function expect(cond, message) {
  if (cond) {
    console.log(`  ✓ ${message}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${message}`);
  }
}

/* ---------- 1. 组件 SSR 渲染 ---------- */
const html = (el) => renderToStaticMarkup(el);

console.log('[smoke] SSR 渲染 dist/index.js 导出的组件');

const button = html(createElement(Button, { variant: 'primary', icon: 'search' }, '查询'));
expect(button.includes('<button'), 'Button 渲染出 <button> 元素');
expect(button.includes('bg-brand'), 'Button primary 变体带语义类 bg-brand');
expect(button.includes('查询'), 'Button 渲染子文案');
expect(button.includes('data-icon="search"'), 'Button icon 渲染内置图标');

const table = html(
  createElement(
    Table,
    {
      columns: [
        { key: 'name', title: '名称', dataIndex: 'name' },
        { key: 'age', title: '年龄', dataIndex: 'age' },
      ],
      dataSource: [
        { id: 1, name: '栗子', age: 3 },
      ],
      rowKey: (row) => row.id,
    },
  ),
);
expect(table.includes('栗子') && table.includes('名称'), 'Table 渲染列头与行数据');

const editableTable = html(
  createElement(
    EditableTable,
    {
      columns: [{ key: 'k', title: '参数键', dataIndex: 'k' }],
      value: [{ id: 1, k: 'host' }],
      rowKey: (row) => row.id,
      recordCreatorProps: {
        record: () => ({ id: 2, k: '' }),
        creatorButtonText: '添加参数',
      },
    },
  ),
);
expect(
  editableTable.includes('参数键') &&
    editableTable.includes('host') &&
    editableTable.includes('添加参数'),
  'EditableTable 渲染列头、数据行与添加按钮',
);

/* Modal / Drawer 走 portal，属客户端组件，不参与 SSR 断言；用纯 DOM 组件代替 */
const tabs = html(
  createElement(
    Tabs,
    {
      items: [
        { key: 'a', label: '基础' },
        { key: 'b', label: '高级' },
      ],
      activeKey: 'a',
      onChange: () => {},
    },
  ),
);
expect(tabs.includes('基础') && tabs.includes('高级'), 'Tabs 渲染页签');

const TAB_BAR_ITEMS = [
  { key: 'a', label: '概览', count: 3 },
  { key: 'b', label: '明细' },
  { key: 'c', label: '已锁定', disabled: true },
];
const tabBar = html(
  createElement(TabBar, {
    items: TAB_BAR_ITEMS,
    activeKey: 'b',
    onChange: () => {},
    onClose: () => {},
  }),
);
expect(
  tabBar.includes('role="tablist"') &&
    tabBar.includes('scrollbar-none') &&
    tabBar.includes('overflow-x-auto'),
  'TabBar 渲染可横向溢出的页签条（tablist 语义 + 隐藏滚动条）',
);
expect(
  tabBar.includes('aria-selected="true"') &&
    tabBar.split('aria-selected="true"').length - 1 === 1 &&
    tabBar.split('bg-brand-subtle').length - 1 === 1 &&
    tabBar.split('border-line').length - 1 >= 2,
  'TabBar 只有激活项用品牌浅底（卡片式），其余为常规描边卡片',
);
// 关闭按钮在卡片流内占位（不绝对定位）：避免悬停位移，也不会压住标签文字
expect(
  tabBar.split('aria-label="关闭页签"').length - 1 === 2 &&
    tabBar.split('aria-label="关闭页签"').length - 1 < TAB_BAR_ITEMS.length &&
    !tabBar.includes('absolute'),
  'TabBar 只给可关闭的页签渲染关闭按钮（禁用项无关闭按钮），且不使用绝对定位',
);

expect(
  !html(
    createElement(TabBar, { items: TAB_BAR_ITEMS, activeKey: 'a', onChange: () => {} }),
  ).includes('aria-label="关闭页签"'),
  'TabBar 未传 onClose 时整个组件不渲染关闭按钮',
);
expect(
  !html(
    createElement(TabBar, {
      items: TAB_BAR_ITEMS,
      activeKey: 'a',
      onChange: () => {},
      onClose: () => {},
      closable: false,
    }),
  ).includes('aria-label="关闭页签"'),
  'TabBar closable=false 时整体收掉关闭按钮',
);
expect(
  html(
    createElement(TabBar, {
      items: TAB_BAR_ITEMS,
      activeKey: 'a',
      onChange: () => {},
      extra: createElement('button', null, '新建页签'),
    }),
  ).includes('新建页签'),
  'TabBar extra 渲染右侧常驻操作区',
);

/* ---------- PageTabs：页面标签栏（§9.18） ---------- */
// 标签集合是模块级 store（无 props 注入），故先垫状态再渲染
const PAGE_TAB_MENUS = [
  { path: '/dashboard', label: '首页', icon: 'home' },
  { path: '/bi/dataset', label: '数据集管理', icon: 'dataset' },
];
syncTabOwner('smoke');
openTab('/dashboard');
openTab('/bi/dataset', '?page=2');
const pageTabs = html(
  createElement(PageTabs, {
    menus: PAGE_TAB_MENUS,
    pathname: '/bi/dataset',
    search: '?page=2',
    onNavigate: () => {},
  }),
);
expect(
  pageTabs.includes('role="tablist"') &&
    pageTabs.includes('首页') &&
    pageTabs.includes('数据集管理'),
  'PageTabs 由菜单解析标签文案（首页 + 当前页）',
);
expect(
  pageTabs.split('aria-selected="true"').length - 1 === 1,
  'PageTabs 只有当前路径的标签是激活态',
);
// 2 个可关标签 + 首页不可关：只应出现 1 个关闭键（首页那一个没有）
expect(
  pageTabs.split('aria-label="关闭页签"').length - 1 === 1,
  'PageTabs 首页标签不渲染关闭按钮，其余可关（首页在列表首位）',
);
expect(
  pageTabs.includes('标签操作'),
  'PageTabs 标签数 > 1 时渲染「标签操作」下拉（关闭其他 / 关闭全部）',
);
clearTabs();
expect(
  html(
    createElement(PageTabs, {
      menus: PAGE_TAB_MENUS,
      pathname: '/403',
      onNavigate: () => {},
    }),
  ) === '',
  'PageTabs 没有可见标签时不渲染空条（未知路径不开标签）',
);
const section = html(
  createElement(SectionCard, { title: '区块标题' }, createElement('div', null, '区块内容')),
);
expect(section.includes('区块标题') && section.includes('bg-surface'), 'SectionCard 渲染卡片');

const pageContainer = html(
  createElement(
    PageContainer,
    { title: '页面标题', actions: createElement('button', null, '操作') },
    createElement('div', null, '主体内容'),
  ),
);
expect(
  pageContainer.includes('页面标题') &&
    pageContainer.includes('bg-canvas') &&
    pageContainer.includes('bg-surface') &&
    pageContainer.includes('主体内容'),
  'PageContainer 渲染传统页面头、白底卡片与底色边距',
);

const splitPage = html(
  createElement(SplitPage, null,
    createElement(SplitPane, { width: 'wide' },
      createElement(SplitToolbar, null, createElement('span', null, '左栏标题')),
      createElement(SplitBody, null, createElement('div', null, '左栏内容')),
    ),
    createElement(SplitPane, null,
      createElement(SplitToolbar, null, createElement('span', null, '右栏标题')),
      createElement(SplitBody, null, createElement('div', null, '右栏内容')),
    ),
  ),
);
expect(
  splitPage.includes('lg:flex-row') &&
    splitPage.includes('lg:divide-x') &&
    splitPage.includes('lg:w-[450px]') &&
    splitPage.includes('左栏内容') &&
    splitPage.includes('右栏内容'),
  'SplitPage 渲染 divide 分栏、栏位宽度档位与两栏内容',
);
expect(
  splitPage.includes('h-8') && splitPage.includes('overflow-auto'),
  'SplitToolbar 等高（h-8）与 SplitBody 列内滚动（overflow-auto）生效',
);

const icon = html(createElement(Icon, { name: 'dashboard' }));
expect(icon.includes('viewBox="0 0 24 24"'), 'Icon 渲染 24×24 线性 SVG');

expect(html(createElement(Input, { placeholder: '请输入' })).includes('placeholder="请输入"'), 'Input 渲染占位符');
expect(html(createElement(Switch, { checked: true, onChange: () => {} })).includes('checked'), 'Switch 渲染选中态');
expect(html(createElement(Tag, { tone: 'success' }, '正常')).includes('正常'), 'Tag 渲染文案');
expect(html(createElement(Badge, { count: 9 })).includes('9'), 'Badge 渲染角标');
expect(html(createElement(Spinner, { size: 14 })).includes('animate-spin'), 'Spinner 渲染旋转指示器');
expect(html(createElement(Skeleton, { lines: 3 })).length > 0, 'Skeleton 渲染骨架');
expect(html(createElement(EmptyState, { title: '暂无数据' })).includes('暂无数据'), 'EmptyState 渲染空态');
expect(html(createElement(StatusDot, { text: '运行中' })).includes('运行中'), 'StatusDot 渲染状态点文案');
expect(html(createElement(Pagination, { page: 1, pageSize: 10, total: 50, onChange: () => {} })).length > 0, 'Pagination 渲染分页');
expect(html(createElement(Select, { value: 'a', options: [{ value: 'a', label: 'A' }], onChange: () => {} })).includes('A'), 'Select 渲染选中项');
expect(html(createElement(MultiSelect, { value: ['a'], options: [{ value: 'a', label: 'A' }], onChange: () => {} })).includes('A'), 'MultiSelect 渲染多选选中项');
expect(html(createElement(Segmented, { value: '1', options: ['1', '2'], onChange: () => {} })).includes('1'), 'Segmented 渲染分段控件');
expect(html(createElement(Popconfirm, { title: '确定吗', children: createElement('button', null, '删除') })).includes('删除'), 'Popconfirm 渲染触发元素');
expect(html(createElement(DatePicker, { value: '2026-09-06', onChange: () => {} })).includes('2026-09-06'), 'DatePicker 渲染日期');
expect(
  html(
    createElement(DatePicker, { value: '2026-09-06 09:30', showTime: true, onChange: () => {} }),
  ).includes('2026-09-06 09:30'),
  'DatePicker showTime 渲染日期时间',
);
expect(html(createElement(Slider, { value: 50, onChange: () => {} })).includes('role="slider"'), 'Slider 渲染滑块');
expect(html(createElement(StatCard, { title: '指标', value: 100 })).includes('指标'), 'StatCard 渲染指标卡');
expect(html(createElement(ColorInput, { value: '#1a6ce0', onChange: () => {} })).length > 0, 'ColorInput 渲染取色器');
expect(html(createElement(CountNumber, { value: 1234 })).includes('span'), 'CountNumber 渲染数字容器');

const appHeader = html(
  createElement(AppHeader, {
    brand: { title: 'Chestnut 控制台' },
    children: createElement('span', null, '页面标题'),
  }),
);
expect(
  appHeader.includes('data-app-header') &&
    appHeader.includes('data-app-header-brand') &&
    appHeader.includes('页面标题'),
  'AppHeader 渲染全宽顶栏与品牌区',
);

const MENU_ITEMS = [
  {
    id: 'catalog-a',
    label: '数据管理',
    icon: createElement(Icon, { name: 'grid' }),
    children: [
      { id: 'leaf-1', label: '数据集', path: '/bi/dataset', icon: createElement(Icon, { name: 'grid' }) },
      { id: 'leaf-2', label: '数据源', path: '/bi/source', icon: createElement(Icon, { name: 'link' }) },
    ],
  },
  { id: 'leaf-3', label: '大屏列表', path: '/bi/screen', icon: createElement(Icon, { name: 'dashboard' }) },
];

const sideMenuExpanded = html(
  createElement(SideMenu, {
    items: MENU_ITEMS,
    activePath: '/bi/dataset',
    brand: { title: 'Chestnut 控制台' },
    version: 'v0.1.0',
    onToggleCollapsed: () => {},
  }),
);
expect(
  sideMenuExpanded.includes('w-[212px]') &&
    sideMenuExpanded.includes('Chestnut 控制台') &&
    sideMenuExpanded.includes('数据集') &&
    sideMenuExpanded.includes('数据管理') &&
    sideMenuExpanded.includes('v0.1.0'),
  'SideMenu 展开态渲染 212px、品牌区、分组与二级菜单、版本号',
);
expect(
  sideMenuExpanded.includes('aria-current="page"') && sideMenuExpanded.includes('bg-brand-subtle'),
  'SideMenu 当前项高亮并带 aria-current',
);
// 品牌条是当前项独有的 2px 竖条（w-0.5 + bg-brand），展开态只应出现在命中的叶子项上
expect(
  sideMenuExpanded.split('w-0.5').length - 1 === 1,
  '当前项左侧渲染唯一一条 2px 品牌条',
);

const sideMenuCollapsed = html(
  createElement(SideMenu, {
    items: MENU_ITEMS,
    activePath: '/bi/dataset',
    collapsed: true,
    brand: { title: 'Chestnut 控制台' },
    onToggleCollapsed: () => {},
  }),
);
expect(
  sideMenuCollapsed.includes('w-14') &&
    !sideMenuCollapsed.includes('w-[212px]') &&
    sideMenuCollapsed.includes('aria-label="数据管理"') &&
    sideMenuCollapsed.includes('aria-label="大屏列表"') &&
    !sideMenuCollapsed.includes('>数据管理<') &&
    !sideMenuCollapsed.includes('>数据集<'),
  'SideMenu 折叠态宽度 56px（w-14）、只留图标但保留可访问名称',
);
expect(
  sideMenuCollapsed.includes('bg-brand-subtle') && sideMenuCollapsed.split('w-0.5').length - 1 === 1,
  'SideMenu 折叠态把当前项标识上移到持有当前页的一级分组',
);
expect(
  !sideMenuCollapsed.includes('justify-between'),
  'SideMenu 折叠态底部工具条居中（不用 justify-between 把按钮挤到左边）',
);

const iconPickerEmpty = html(createElement(IconPicker, { value: '', onChange: () => {} }));
expect(
  iconPickerEmpty.includes('请选择图标') &&
    iconPickerEmpty.includes('h-8') &&
    iconPickerEmpty.includes('aria-haspopup="listbox"'),
  'IconPicker 未选时渲染占位文案、与 Input 等高的触发器与 listbox 语义',
);

const iconPickerFilled = html(createElement(IconPicker, { value: 'menu-fold', onChange: () => {} }));
expect(
  iconPickerFilled.includes('menu-fold') && iconPickerFilled.includes('data-icon="menu-fold"'),
  'IconPicker 已选时同时渲染图标本身与图标标识名',
);
expect(
  !iconPickerFilled.includes('请选择图标'),
  'IconPicker 已选时不再显示占位文案',
);

expect(typeof cn === 'function', '导出 cn 工具');expect(Array.isArray(ICON_NAMES) && ICON_NAMES.length > 40, `导出 ICON_NAMES（当前 ${ICON_NAMES.length} 个图标）`);
expect(BRANDS.join(',') === 'blue,orange,pink', '导出品牌清单 BRANDS');

/* ---------- 2. CSS 产物断言 ---------- */
console.log('[smoke] 校验 dist/chestnut.css');
const css = readFileSync(join(root, 'dist', 'chestnut.css'), 'utf8');
for (const needle of [
  '--bg-canvas:',
  '--b-solid:',
  /* 压缩产物里属性选择器不带引号 */
  'data-mode=dark',
  'data-mode=eye',
  'data-brand=pink',
  'data-header-layout=continuous',
  '--h-header:56px',
  '--e-100:',
  '--e-950:',
  '.bg-brand{',
  '.text-ink-2{',
  '.text-13{',
  '.border-line{',
  /* TabBar 溢出用滚动而非换行：隐藏滚动条的类必须真的落到产物里 */
  '.scrollbar-none{',
  '.shadow-popup{',
  '.animate-toast-in{',
  /* Dropdown/Modal/Drawer 入场动画（曾经引用未安装插件的类而静默失效） */
  '.animate-menu-in{',
  '.animate-modal-in{',
  '.animate-drawer-in{',
  /* 明暗切换过渡（DOC-05 §9.12）：类 + 时长变量缺一不可，少了就是硬切 */
  'html.theme-transition',
  '--theme-transition-ms:',
  '.z-toast{',
  ':focus-visible',
]) {
  expect(css.includes(needle), `chestnut.css 含 ${needle}`);
}

if (failed > 0) {
  console.error(`[smoke] ${failed} 项断言失败`);
  process.exit(1);
}
console.log('[smoke] 全部通过');
