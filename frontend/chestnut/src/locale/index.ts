/**
 * Chestnut UI 内建多语言（零依赖，不引入任何 i18n 库）。
 *
 * - 词典为扁平 key → 模板串，`{name}` 占位由 `formatMessage` 替换；
 * - `setLocale` 供应用在语言切换时调用，命令式 API（toast / confirm）通过
 *   `localeText` 即时取词；React 组件用 `useLocaleText()` 订阅切换并重渲染；
 * - 未命中的 key 原样返回，便于调用方直接传入业务文案兜底。
 */
import { useSyncExternalStore } from 'react';

export type ChestnutLocale = 'zh-CN' | 'en-US';

export type LocaleMessages = Record<string, string>;

const zhCN: LocaleMessages = {
  /* 通用 */
  'common.ok': '确定',
  'common.cancel': '取消',
  'common.clear': '清空',
  'common.close': '关闭',
  'common.edit': '编辑',
  'common.delete': '删除',
  'common.search': '查询',
  'common.reset': '重置',
  'common.save': '保存',
  'common.saving': '保存中…',
  'common.loading': '加载中…',
  'common.expand': '展开',
  'common.collapse': '收起',

  /* 分页 */
  'pagination.total': '共 {total} 条',
  'pagination.pageInfo': '第 {page}/{totalPages} 页',
  'pagination.prevPage': '上一页',
  'pagination.nextPage': '下一页',
  'pagination.perPagePrefix': '每页',
  'pagination.perPageSuffix': '条',
  'pagination.pageSizeLabel': '每页条数',

  /* 表格 */
  'table.empty': '暂无数据',
  'table.loading': '加载中…',
  'table.expandDetail': '展开详情',
  'table.collapseDetail': '收起详情',

  /* 错误态 */
  'errorState.title': '加载失败',
  'errorState.retry': '重试',
  'errorState.traceId': '追踪号 {id}',

  /* 下拉选择 */
  'select.placeholder': '请选择',
  'select.clear': '清除选择',

  /* 多选 */
  'multiSelect.placeholder': '请选择',
  'multiSelect.clear': '清空全部选择',
  'multiSelect.clearShort': '清空',
  'multiSelect.search': '搜索候选选项...',
  'multiSelect.remove': '移除 {label}',
  'multiSelect.selectedCount': '已选 {count} 项',
  'multiSelect.selectAll': '全选',

  /* 树 */
  'tree.empty': '暂无节点',
  'tree.expand': '展开',
  'tree.collapse': '折叠',

  /* 日期 */
  'datePicker.weekday.1': '一',
  'datePicker.weekday.2': '二',
  'datePicker.weekday.3': '三',
  'datePicker.weekday.4': '四',
  'datePicker.weekday.5': '五',
  'datePicker.weekday.6': '六',
  'datePicker.weekday.7': '日',
  'datePicker.today': '今天',
  'datePicker.todayShort': '今日',
  'datePicker.yesterday': '昨天',
  'datePicker.last7Days': '近 7 天',
  'datePicker.last30Days': '近 30 天',
  'datePicker.thisMonth': '本月',
  'datePicker.placeholder': '请选择日期',
  'datePicker.placeholderDateTime': '请选择日期时间',
  'datePicker.rangePlaceholder': '开始日期 ~ 结束日期',
  'datePicker.hour': '时',
  'datePicker.minute': '分',
  'datePicker.now': '现在',
  'datePicker.clear': '清空日期',
  'datePicker.prevYear': '上一年',
  'datePicker.prevMonth': '上一月',
  'datePicker.nextMonth': '下一月',
  'datePicker.nextYear': '下一年',
  'datePicker.monthTitle': '{year} 年 {month} 月',

  /* 可编辑表格 */
  'editableTable.addRow': '添加一行数据',
  'editableTable.actions': '操作',

  /* 弹层 */
  'modal.close': '关闭',
  'drawer.close': '关闭',
  'toast.close': '关闭提示',
  'dropdown.more': '更多操作',

  /* 数字输入 */
  'numberInput.increase': '增加',
  'numberInput.decrease': '减少',

  /* 搜索栏 */
  'searchBar.expand': '展开',
  'searchBar.collapse': '收起',

  /* 页头 */
  'pageHeader.back': '返回',
  'pageContainer.back': '返回上一页',

  /* 颜色输入 */
  'colorInput.default': '默认',
  'colorInput.pickColor': '选择颜色',
  'colorInput.unsetHint': '未设置（点击选择颜色）',
  'colorInput.panel': '取色面板',
  'colorInput.hue': '色相',
  'colorInput.hex': '色值',
  'colorInput.alpha': '透明度 {value}%',
  'colorInput.unsetDefault': '未设置/默认',

  /* 组合输入 */
  'comboInput.clear': '清除输入',
  'comboInput.expand': '展开候选',

  /* 主题 */
  'theme.mode': '配色模式',
  'theme.light': '浅色',
  'theme.dark': '深色',
  'theme.eye': '护眼',
  'theme.brandLabel': '品牌色：{label}',
  'theme.brand.blue': '静水蓝',
  'theme.brand.orange': '琥珀橙',
  'theme.brand.pink': '蔷薇粉',
  'theme.settings.title': '主题设置',
  'theme.settings.description': '调整外观以适应您的偏好，所有更改即时生效。',
  'theme.settings.palette': '色彩预设',
  'theme.settings.radius': '圆角',
  'theme.settings.font': '字体',
  'theme.settings.headerHeight': '顶栏高度',
  'theme.settings.headerLayout': '顶栏布局',
  'theme.settings.layoutSegmented': '分段式',
  'theme.settings.layoutContinuous': '贯穿式',
  'theme.settings.tabStyle': '标签栏风格',
  'theme.settings.size': '全局尺寸',
  'theme.settings.tabStyle.card': '卡片',
  'theme.settings.tabStyle.smooth': '圆弧',
  'theme.settings.tabStyle.line': '下划线',
  'theme.settings.tabStyle.capsule': '胶囊',
  'theme.settings.tabStyle.flat': '平铺',
  'theme.settings.size.sm': '紧凑 (小)',
  'theme.settings.size.md': '默认 (中)',
  'theme.settings.size.lg': '宽松 (大)',
  'theme.settings.tabBarBg': '标签栏背景',
  'theme.settings.tabBarBgAuto': '跟随主题 (默认)',
  'theme.settings.tabBarBgWhite': '纯白',
  'theme.settings.tabBarBgCanvas': '画布灰',
  'theme.settings.tabBarBgWarm': '暖米黄',
  'theme.settings.tabBarBgTransparent': '透明',
  'theme.settings.tabBarBgCustom': '自定义',
  'theme.settings.pageMargin': '页面外边距',
  'theme.settings.pagePadding': '页面内边距',
  'theme.settings.headerPadding': '页头内边距',
  'theme.settings.modalPadding': '弹窗内边距',
  'theme.settings.menuPadding': '菜单内边距',
  'theme.settings.paddingTitle': '统一内边距设计',
  'theme.settings.unifiedPadding': '内边距方案',
  'theme.settings.paddingCompact': '紧凑',
  'theme.settings.paddingStandard': '规范默认',
  'theme.settings.paddingLoose': '宽松',
  'theme.settings.reset': '重置外观',
  'theme.settings.resetHint': '恢复色彩预设、圆角、字体、标签栏、全局尺寸、统一内边距与背景为默认值（不影响明暗模式与品牌色）',

  /* 侧边栏导航 */
  'sideMenu.nav': '主菜单',
  'sideMenu.expand': '展开菜单',
  'sideMenu.collapse': '折叠菜单',
  'sideMenu.close': '关闭菜单',
  'sideMenu.empty': '当前账号没有可见菜单，请联系管理员分配权限',

  /* 图标选择器 */
  'iconPicker.placeholder': '请选择图标',
  'iconPicker.search': '搜索图标',
  'iconPicker.empty': '没有匹配的图标',
  'iconPicker.clear': '清除图标',
  'iconPicker.listLabel': '图标列表',
  'iconPicker.count': '共 {count} 个',

  /* 标签栏 */
  'tabBar.close': '关闭页签',
  'pageTabs.more': '标签操作',
  'pageTabs.closeCurrent': '关闭当前',
  'pageTabs.closeOthers': '关闭其他',
  'pageTabs.closeAll': '关闭全部',
};

const enUS: LocaleMessages = {
  'common.ok': 'OK',
  'common.cancel': 'Cancel',
  'common.clear': 'Clear',
  'common.close': 'Close',
  'common.edit': 'Edit',
  'common.delete': 'Delete',
  'common.search': 'Search',
  'common.reset': 'Reset',
  'common.save': 'Save',
  'common.saving': 'Saving…',
  'common.loading': 'Loading…',
  'common.expand': 'Expand',
  'common.collapse': 'Collapse',

  'pagination.total': '{total} items',
  'pagination.pageInfo': 'Page {page}/{totalPages}',
  'pagination.prevPage': 'Previous page',
  'pagination.nextPage': 'Next page',
  'pagination.perPagePrefix': 'Per page',
  'pagination.perPageSuffix': '',
  'pagination.pageSizeLabel': 'Rows per page',

  'table.empty': 'No data',
  'table.loading': 'Loading…',
  'table.expandDetail': 'Expand details',
  'table.collapseDetail': 'Collapse details',

  'errorState.title': 'Failed to load',
  'errorState.retry': 'Retry',
  'errorState.traceId': 'Trace ID {id}',

  'select.placeholder': 'Select',
  'select.clear': 'Clear selection',

  'multiSelect.placeholder': 'Select',
  'multiSelect.clear': 'Clear all',
  'multiSelect.clearShort': 'Clear',
  'multiSelect.search': 'Search options...',
  'multiSelect.remove': 'Remove {label}',
  'multiSelect.selectedCount': '{count} selected',
  'multiSelect.selectAll': 'Select all',

  'tree.empty': 'No nodes',
  'tree.expand': 'Expand',
  'tree.collapse': 'Collapse',

  'datePicker.weekday.1': 'Mo',
  'datePicker.weekday.2': 'Tu',
  'datePicker.weekday.3': 'We',
  'datePicker.weekday.4': 'Th',
  'datePicker.weekday.5': 'Fr',
  'datePicker.weekday.6': 'Sa',
  'datePicker.weekday.7': 'Su',
  'datePicker.today': 'Today',
  'datePicker.todayShort': 'Today',
  'datePicker.yesterday': 'Yesterday',
  'datePicker.last7Days': 'Last 7 days',
  'datePicker.last30Days': 'Last 30 days',
  'datePicker.thisMonth': 'This month',
  'datePicker.placeholder': 'Select a date',
  'datePicker.placeholderDateTime': 'Select a date & time',
  'datePicker.rangePlaceholder': 'Start date ~ End date',
  'datePicker.hour': 'Hour',
  'datePicker.minute': 'Minute',
  'datePicker.now': 'Now',
  'datePicker.clear': 'Clear date',
  'datePicker.prevYear': 'Previous year',
  'datePicker.prevMonth': 'Previous month',
  'datePicker.nextMonth': 'Next month',
  'datePicker.nextYear': 'Next year',
  'datePicker.monthTitle': '{month}/{year}',

  'editableTable.addRow': 'Add a row',
  'editableTable.actions': 'Actions',

  'modal.close': 'Close',
  'drawer.close': 'Close',
  'toast.close': 'Dismiss notification',
  'dropdown.more': 'More actions',

  'numberInput.increase': 'Increase',
  'numberInput.decrease': 'Decrease',

  'searchBar.expand': 'Expand',
  'searchBar.collapse': 'Collapse',

  'pageHeader.back': 'Back',
  'pageContainer.back': 'Go back',

  'colorInput.default': 'Default',
  'colorInput.pickColor': 'Pick color',
  'colorInput.unsetHint': 'Unset (click to pick a color)',
  'colorInput.panel': 'Color picker',
  'colorInput.hue': 'Hue',
  'colorInput.hex': 'Hex',
  'colorInput.alpha': 'Opacity {value}%',
  'colorInput.unsetDefault': 'Unset/Default',

  'comboInput.clear': 'Clear input',
  'comboInput.expand': 'Show options',

  'theme.mode': 'Color mode',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'theme.eye': 'Eye comfort',
  'theme.brandLabel': 'Brand: {label}',
  'theme.brand.blue': 'Serene Blue',
  'theme.brand.orange': 'Amber Orange',
  'theme.brand.pink': 'Rose Pink',
  'theme.settings.title': 'Theme settings',
  'theme.settings.description': 'Adjust the look to your preference. Changes apply instantly.',
  'theme.settings.palette': 'Color preset',
  'theme.settings.radius': 'Corner radius',
  'theme.settings.font': 'Font',
  'theme.settings.headerHeight': 'Header height',
  'theme.settings.headerLayout': 'Header layout',
  'theme.settings.layoutSegmented': 'Segmented',
  'theme.settings.layoutContinuous': 'Continuous',
  'theme.settings.tabStyle': 'Tab bar style',
  'theme.settings.size': 'Global size',
  'theme.settings.tabStyle.card': 'Card',
  'theme.settings.tabStyle.smooth': 'Smooth',
  'theme.settings.tabStyle.line': 'Underline',
  'theme.settings.tabStyle.capsule': 'Capsule',
  'theme.settings.tabStyle.flat': 'Flat',
  'theme.settings.size.sm': 'Compact (sm)',
  'theme.settings.size.md': 'Default (md)',
  'theme.settings.size.lg': 'Loose (lg)',
  'theme.settings.tabBarBg': 'Tab bar background',
  'theme.settings.tabBarBgAuto': 'Follow theme (default)',
  'theme.settings.tabBarBgWhite': 'Pure white',
  'theme.settings.tabBarBgCanvas': 'Canvas gray',
  'theme.settings.tabBarBgWarm': 'Warm beige',
  'theme.settings.tabBarBgTransparent': 'Transparent',
  'theme.settings.tabBarBgCustom': 'Custom',
  'theme.settings.pageMargin': 'Page margin',
  'theme.settings.pagePadding': 'Page padding',
  'theme.settings.headerPadding': 'Header padding',
  'theme.settings.modalPadding': 'Modal / Dialog padding',
  'theme.settings.menuPadding': 'Menu / Nav item padding',
  'theme.settings.paddingTitle': 'Unified Padding System',
  'theme.settings.unifiedPadding': 'Padding preset',
  'theme.settings.paddingCompact': 'Compact',
  'theme.settings.paddingStandard': 'Default',
  'theme.settings.paddingLoose': 'Loose',
  'theme.settings.reset': 'Reset appearance',
  'theme.settings.resetHint': 'Restore color preset, radius, font, tab style, size, padding system and background to defaults (keeps mode and brand)',

  /* Sidebar navigation */
  'sideMenu.nav': 'Main menu',
  'sideMenu.expand': 'Expand menu',
  'sideMenu.collapse': 'Collapse menu',
  'sideMenu.close': 'Close menu',
  'sideMenu.empty': 'No menu is available for this account. Ask an administrator to grant permissions.',

  /* Icon picker */
  'iconPicker.placeholder': 'Select an icon',
  'iconPicker.search': 'Search icons',
  'iconPicker.empty': 'No matching icons',
  'iconPicker.clear': 'Clear icon',
  'iconPicker.listLabel': 'Icon list',
  'iconPicker.count': '{count} icons',

  /* Tab bar */
  'tabBar.close': 'Close tab',
  'pageTabs.more': 'Tab actions',
  'pageTabs.closeCurrent': 'Close current',
  'pageTabs.closeOthers': 'Close others',
  'pageTabs.closeAll': 'Close all',
};

const DICTS: Record<ChestnutLocale, LocaleMessages> = { 'zh-CN': zhCN, 'en-US': enUS };

let currentLocale: ChestnutLocale = 'zh-CN';
const listeners = new Set<() => void>();

/** 切换组件库语言；不认识的取值保持原语言不变 */
export function setLocale(locale: ChestnutLocale): void {
  if (!(locale in DICTS) || locale === currentLocale) return;
  currentLocale = locale;
  listeners.forEach((fn) => fn());
}

export function getLocale(): ChestnutLocale {
  return currentLocale;
}

/** 取词：命中返回模板（已做 {var} 替换），未命中返回 fallback（默认 key 本身） */
export function localeText(
  key: string,
  vars?: Record<string, unknown>,
  fallback?: string,
): string {
  const template = DICTS[currentLocale][key] ?? DICTS['zh-CN'][key] ?? fallback ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (raw, name: string) =>
    name in vars ? String(vars[name]) : raw,
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React 组件用：订阅语言切换触发重渲染，返回稳定的取词函数。
 * localeText 每次调用都读模块级当前语言，因此重渲染后自然返回新语言的文案。
 */
export function useLocaleText(): typeof localeText {
  // 第三参为 SSR 快照：react-dom/server 的 renderToString 必需
  useSyncExternalStore(subscribe, getLocale, getLocale);
  return localeText;
}
