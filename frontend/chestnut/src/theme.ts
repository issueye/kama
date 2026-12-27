/**
 * Chestnut 主题控制（从 BigBI `store/theme.ts` 收编，去除 zustand 依赖）。
 *
 * 两个正交维度：brand（蓝/橙/粉）× mode（浅/深/护眼），落到 DOM 上只是
 * `<html data-brand data-mode style="color-scheme">` 三个属性，CSS 变量随之切换，
 * 因此切主题不需要重渲染 React 树，也不需要刷新页面。
 *
 * 护眼（eye）是浅色系的**第三档模式**，不是叠加开关：它有自己的暖中性阶
 * （`--e-*`，与冷灰阶逐档等明度），语义映射与浅色模式一一对应。因此它与明/暗互斥，
 * 且 `color-scheme` 取 `light`（原生滚动条、表单控件跟随暖色浅底而非深底）。
 *
 * auto 语义：首次访问跟随 prefers-color-scheme；用户手动点过任一模式后 auto 关闭。
 * **auto 永远解析不出 eye** —— 系统没有"护眼"偏好，护眼只能是用户的显式选择。
 * 状态持久化在 localStorage；宿主应用若在首帧前自行预着色，可直接调用
 * `initTheme()`（幂等）或读同一存储键，保证不跳色。
 */
import { useSyncExternalStore } from 'react';

export const BRANDS = ['blue', 'orange', 'pink'] as const;
export type Brand = (typeof BRANDS)[number];
/** 三档配色模式：浅色 / 深色 / 护眼（暖米黄）。后两者互斥，`toggleMode` 按此顺序循环。 */
export const MODES = ['light', 'dark', 'eye'] as const;
export type Mode = (typeof MODES)[number];

export const BRAND_LABEL: Record<Brand, string> = {
  blue: '静水蓝',
  orange: '琥珀橙',
  pink: '蔷薇粉',
};

/* ------------------------------------------------------------------ */
/* 外观扩展维度：色彩预设 × 圆角 × 字体                                  */
/*                                                                     */
/* 与 brand/mode 同一套机制：只是 <html> 上的 data-* 属性，CSS 变量      */
/* 随之切换，不触发 React 重渲染。持久化与主题同键（chestnut.theme）。   */
/* ------------------------------------------------------------------ */

/** 色彩风格预设：决定品牌色相的外衣（映射到 --b-* 重定向层） */
export const PALETTES = ['default', 'violet', 'teal', 'rose', 'amber', 'cyan'] as const;
export type Palette = (typeof PALETTES)[number];

/** 圆角档位：重设 --r-* 阶梯（none=直角 / subtle=微圆 / medium=中圆 / large=规范默认 8px） */
export const RADII = ['none', 'subtle', 'medium', 'large'] as const;
export type Radius = (typeof RADII)[number];

/** 界面字体：sans=系统黑体族（默认，规范唯一推荐）/ serif=衬线族（宋体系） */
export const FONTS = ['sans', 'serif'] as const;
export type Font = (typeof FONTS)[number];

export const HEADER_LAYOUTS = ['segmented', 'continuous'] as const;
export type HeaderLayout = (typeof HEADER_LAYOUTS)[number];
export const HEADER_HEIGHT_MIN = 44;
export const HEADER_HEIGHT_MAX = 80;
export const HEADER_HEIGHT_DEFAULT = 56;
export const HEADER_LAYOUT_DEFAULT: HeaderLayout = 'segmented';

/** 菜单标签页样式：card=卡片 / smooth=圆弧 / line=下划线 / capsule=胶囊 / flat=平铺 */
export const TAB_STYLES = ['card', 'smooth', 'line', 'capsule', 'flat'] as const;
export type TabStyle = (typeof TAB_STYLES)[number];
export const TAB_STYLE_DEFAULT: TabStyle = 'card';

/** 全局尺寸密度：sm=紧凑 / md=默认 / lg=宽松 */
export const THEME_SIZES = ['sm', 'md', 'lg'] as const;
export type ThemeSize = (typeof THEME_SIZES)[number];
export const THEME_SIZE_DEFAULT: ThemeSize = 'md';

/** 页面外边距与内边距（px） */
export const PAGE_MARGIN_MIN = 0;
export const PAGE_MARGIN_MAX = 32;
export const PAGE_MARGIN_DEFAULT = 16;

export const PAGE_PADDING_MIN = 0;
export const PAGE_PADDING_MAX = 40;
export const PAGE_PADDING_DEFAULT = 20;

/** 页头水平内边距（px） */
export const HEADER_PADDING_MIN = 8;
export const HEADER_PADDING_MAX = 32;
export const HEADER_PADDING_DEFAULT = 20;

/** 弹窗/抽屉主体内边距（px） */
export const MODAL_PADDING_MIN = 12;
export const MODAL_PADDING_MAX = 32;
export const MODAL_PADDING_DEFAULT = 20;

/** 菜单项/导航条目内边距（px） */
export const MENU_PADDING_MIN = 6;
export const MENU_PADDING_MAX = 20;
export const MENU_PADDING_DEFAULT = 12;

/**
 * 标签栏背景色默认值：`''` 表示「跟随主题」——
 * 不写内联变量，由样式层的模式感知取值决定（见 appearance.css 的 `--tab-bar-bg`）。
 *
 * 历史包袱：旧版本默认写死 `#ffffff`，导致深色/护眼模式下页签条恒为纯白
 * （违反 DOC-05「禁止 #fff 直用」）。由于旧值会被持久化，无法用值本身区分
 * 「历史默认」与「用户主动选白」，故新增 `tabBarBgTouched` 标记做一次性迁移。
 */
export const TAB_BAR_BG_DEFAULT = '';

export const PALETTE_LABEL: Record<Palette, string> = {
  default: '经典蓝',
  violet: '暮山紫',
  teal: '松石青',
  rose: '蔷薇粉',
  amber: '琥珀橙',
  cyan: '湖水蓝',
};

export const RADIUS_LABEL: Record<Radius, string> = {
  none: '直角',
  subtle: '微圆',
  medium: '中圆',
  large: '默认',
};

export const FONT_LABEL: Record<Font, string> = {
  sans: '黑体',
  serif: '宋体',
};

export const TAB_STYLE_LABEL: Record<TabStyle, string> = {
  card: '卡片',
  smooth: '圆弧',
  line: '下划线',
  capsule: '胶囊',
  flat: '平铺',
};

export const THEME_SIZE_LABEL: Record<ThemeSize, string> = {
  sm: '紧凑 (小)',
  md: '默认 (中)',
  lg: '宽松 (大)',
};

const STORAGE_KEY = 'chestnut.theme';
const DEFAULTS: PersistedTheme = {
  brand: 'blue',
  mode: 'light',
  auto: true,
  palette: 'default',
  radius: 'large',
  font: 'sans',
  headerHeight: HEADER_HEIGHT_DEFAULT,
  headerLayout: HEADER_LAYOUT_DEFAULT,
  tabStyle: TAB_STYLE_DEFAULT,
  size: THEME_SIZE_DEFAULT,
  pageMargin: PAGE_MARGIN_DEFAULT,
  pagePadding: PAGE_PADDING_DEFAULT,
  headerPadding: HEADER_PADDING_DEFAULT,
  modalPadding: MODAL_PADDING_DEFAULT,
  menuPadding: MENU_PADDING_DEFAULT,
  tabBarBg: TAB_BAR_BG_DEFAULT,
  tabBarBgTouched: false,
};

export interface PersistedTheme {
  brand: Brand;
  /** auto=true 时该值只是上一次的实际生效值，用于系统偏好缺失时兜底 */
  mode: Mode;
  auto: boolean;
  /** 色彩风格预设（品牌色相外衣） */
  palette: Palette;
  /** 圆角档位 */
  radius: Radius;
  /** 界面字体族 */
  font: Font;
  headerHeight: number;
  headerLayout: HeaderLayout;
  /** 菜单标签页样式 */
  tabStyle: TabStyle;
  /** 全局尺寸密度 */
  size: ThemeSize;
  /** 页面外边距（px） */
  pageMargin: number;
  /** 页面主体内边距（px） */
  pagePadding: number;
  /** 页头水平内边距（px） */
  headerPadding: number;
  /** 弹窗/抽屉主体内边距（px） */
  modalPadding: number;
  /** 菜单项/导航条目内边距（px） */
  menuPadding: number;
  /** 标签栏背景颜色；空串=跟随主题（不写内联变量） */
  tabBarBg: string;
  /**
   * 用户是否主动设置过标签栏背景。
   * 旧版本把 `#ffffff` 作为默认值持久化，无法与"主动选白"区分；升级时以本标记为准：
   * 未标记 → 视为跟随主题（修掉深色模式下的白条），标记后用户的选择稳定生效。
   */
  tabBarBgTouched: boolean;
}

/** 当前生效主题快照（mode 已是解析后的实际值，auto 仅作标记） */
export interface ThemeState extends PersistedTheme {}

export function normalizeHeaderHeight(value: unknown, fallback = HEADER_HEIGHT_DEFAULT): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(HEADER_HEIGHT_MIN, Math.min(HEADER_HEIGHT_MAX, Math.round(parsed)));
}

export function normalizeHeaderLayout(value: unknown, fallback: HeaderLayout = HEADER_LAYOUT_DEFAULT): HeaderLayout {
  return HEADER_LAYOUTS.includes(value as HeaderLayout) ? (value as HeaderLayout) : fallback;
}

export function normalizeTabStyle(value: unknown, fallback: TabStyle = TAB_STYLE_DEFAULT): TabStyle {
  return TAB_STYLES.includes(value as TabStyle) ? (value as TabStyle) : fallback;
}

export function normalizeThemeSize(value: unknown, fallback: ThemeSize = THEME_SIZE_DEFAULT): ThemeSize {
  return THEME_SIZES.includes(value as ThemeSize) ? (value as ThemeSize) : fallback;
}

export function normalizePageMargin(value: unknown, fallback = PAGE_MARGIN_DEFAULT): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(PAGE_MARGIN_MIN, Math.min(PAGE_MARGIN_MAX, Math.round(parsed)));
}

export function normalizePagePadding(value: unknown, fallback = PAGE_PADDING_DEFAULT): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(PAGE_PADDING_MIN, Math.min(PAGE_PADDING_MAX, Math.round(parsed)));
}

export function normalizeHeaderPadding(value: unknown, fallback = HEADER_PADDING_DEFAULT): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(HEADER_PADDING_MIN, Math.min(HEADER_PADDING_MAX, Math.round(parsed)));
}

export function normalizeModalPadding(value: unknown, fallback = MODAL_PADDING_DEFAULT): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(MODAL_PADDING_MIN, Math.min(MODAL_PADDING_MAX, Math.round(parsed)));
}

export function normalizeMenuPadding(value: unknown, fallback = MENU_PADDING_DEFAULT): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(MENU_PADDING_MIN, Math.min(MENU_PADDING_MAX, Math.round(parsed)));
}

export function normalizeTabBarBg(value: unknown, fallback = TAB_BAR_BG_DEFAULT): string {
  if (typeof value !== 'string') return fallback;
  const s = value.trim();
  return s.length > 0 ? s : fallback;
}

const prefersDark = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

function readStored(): PersistedTheme {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<PersistedTheme>;
    const brand = BRANDS.includes(parsed.brand as Brand) ? (parsed.brand as Brand) : DEFAULTS.brand;
    const mode: Mode = MODES.includes(parsed.mode as Mode) ? (parsed.mode as Mode) : DEFAULTS.mode;
    const auto = typeof parsed.auto === 'boolean' ? parsed.auto : DEFAULTS.auto;
    const palette = PALETTES.includes(parsed.palette as Palette)
      ? (parsed.palette as Palette)
      : DEFAULTS.palette;
    const radius = RADII.includes(parsed.radius as Radius) ? (parsed.radius as Radius) : DEFAULTS.radius;
    const font = FONTS.includes(parsed.font as Font) ? (parsed.font as Font) : DEFAULTS.font;
    const headerHeight = normalizeHeaderHeight(parsed.headerHeight);
    const headerLayout = normalizeHeaderLayout(parsed.headerLayout);
    const tabStyle = normalizeTabStyle(parsed.tabStyle);
    const size = normalizeThemeSize(parsed.size);
    const pageMargin = normalizePageMargin(parsed.pageMargin);
    const pagePadding = normalizePagePadding(parsed.pagePadding);
    const headerPadding = normalizeHeaderPadding(parsed.headerPadding);
    const modalPadding = normalizeModalPadding(parsed.modalPadding);
    const menuPadding = normalizeMenuPadding(parsed.menuPadding);
    // 只有用户主动设置过才采用其取值；否则一律跟随主题（迁移历史默认 #ffffff）。
    const tabBarBgTouched = parsed.tabBarBgTouched === true;
    const tabBarBg = tabBarBgTouched ? normalizeTabBarBg(parsed.tabBarBg) : TAB_BAR_BG_DEFAULT;
    return {
      brand,
      mode,
      auto,
      palette,
      radius,
      font,
      headerHeight,
      headerLayout,
      tabStyle,
      size,
      pageMargin,
      pagePadding,
      headerPadding,
      modalPadding,
      menuPadding,
      tabBarBg,
      tabBarBgTouched,
    };
  } catch {
    return DEFAULTS;
  }
}

function writeStored(state: PersistedTheme): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 隐私模式或配额满：本次会话内主题仍然生效，只是不跨刷新
  }
}

/** 当前应生效的明暗值（auto 时由系统决定） */
export function effectiveMode(state: PersistedTheme): Mode {
  return state.auto ? (prefersDark() ? 'dark' : 'light') : state.mode;
}

/* ------------------------------------------------------------------ */
/* 切换过渡（DOC-05 §9.12 / §11：180ms、--ease-in-out）                  */
/* ------------------------------------------------------------------ */

/**
 * 切换瞬间给 <html> 挂 .theme-transition，由 base.css 把
 * background-color / color / border-color 拉成 180ms 过渡；到点摘类，
 * 元素回到自己组件里的常态过渡（hover 120ms 等）。
 *
 * 为什么不用 requestAnimationFrame 分两帧：过渡比较的是「上一次样式计算的值」，
 * 在同一次样式重算里同时加类 + 改属性，浏览器照样会从旧值插值到新值，不需要额外一帧。
 * 真要分帧反而会在两帧之间露出一次旧色，产生闪一下的观感。
 *
 * 摘类留 20ms 余量：180ms 到点即摘会让最后一次插值被截断，末帧直接跳到位。
 * prefers-reduced-motion 不用在这里分支 —— base.css 已把 --theme-transition-ms 压到 0ms。
 */
const TRANSITION_CLASS = 'theme-transition';
const TRANSITION_MS = 180;
let transitionTimer: ReturnType<typeof setTimeout> | undefined;

function beginThemeTransition(root: HTMLElement): void {
  root.classList.add(TRANSITION_CLASS);
  // 连点明/暗时类已经是挂着的，重置计时即可，不要摘了再加（会漏掉当前这一次的过渡）
  if (transitionTimer !== undefined) clearTimeout(transitionTimer);
  transitionTimer = setTimeout(() => {
    root.classList.remove(TRANSITION_CLASS);
    transitionTimer = undefined;
  }, TRANSITION_MS + 20);
}

/**
 * 把主题落到 `<html>` 上。
 *
 * `animate` 默认关闭：宿主在首帧前调它预着色时属性本来就是空的，
 * 若默认开启会让页面加载时整屏渐变一次。
 */
export function applyTheme(state: PersistedTheme, options?: { animate?: boolean }): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const headerHeight = normalizeHeaderHeight(state.headerHeight);
  const headerLayout = normalizeHeaderLayout(state.headerLayout);
  const tabStyle = normalizeTabStyle(state.tabStyle);
  const size = normalizeThemeSize(state.size);
  const pageMargin = normalizePageMargin(state.pageMargin);
  const pagePadding = normalizePagePadding(state.pagePadding);
  const headerPadding = normalizeHeaderPadding(state.headerPadding);
  const modalPadding = normalizeModalPadding(state.modalPadding);
  const menuPadding = normalizeMenuPadding(state.menuPadding);
  const tabBarBg = normalizeTabBarBg(state.tabBarBg);
  const mode = effectiveMode(state);
  const headerHeightValue = `${headerHeight}px`;
  const pageMarginValue = `${pageMargin}px`;
  const pagePaddingValue = `${pagePadding}px`;
  const headerPaddingValue = `${headerPadding}px`;
  const modalPaddingValue = `${modalPadding}px`;
  const menuPaddingValue = `${menuPadding}px`;
  // 属性没变就不挂类（auto 下系统偏好变化但解析结果相同时走这条）
  const changed =
    root.dataset.brand !== state.brand ||
    root.dataset.mode !== mode ||
    root.dataset.palette !== state.palette ||
    root.dataset.radius !== state.radius ||
    root.dataset.font !== state.font ||
    root.dataset.headerLayout !== headerLayout ||
    root.dataset.tabStyle !== tabStyle ||
    root.dataset.size !== size ||
    root.style.getPropertyValue('--h-header') !== headerHeightValue ||
    root.style.getPropertyValue('--page-margin') !== pageMarginValue ||
    root.style.getPropertyValue('--page-padding') !== pagePaddingValue ||
    root.style.getPropertyValue('--header-padding') !== headerPaddingValue ||
    root.style.getPropertyValue('--modal-padding') !== modalPaddingValue ||
    root.style.getPropertyValue('--menu-padding') !== menuPaddingValue ||
    // 空串表示「跟随主题」：此时不应存在内联变量（'' === 未设置 ✓）
    root.style.getPropertyValue('--tab-bar-bg') !== tabBarBg;
  if (options?.animate && changed) beginThemeTransition(root);
  root.dataset.brand = state.brand;
  root.dataset.mode = mode;
  root.dataset.palette = state.palette;
  root.dataset.radius = state.radius;
  root.dataset.font = state.font;
  root.dataset.headerLayout = headerLayout;
  root.dataset.tabStyle = tabStyle;
  root.dataset.size = size;
  root.style.setProperty('--h-header', headerHeightValue);
  root.style.setProperty('--page-margin', pageMarginValue);
  root.style.setProperty('--page-padding', pagePaddingValue);
  root.style.setProperty('--header-padding', headerPaddingValue);
  root.style.setProperty('--modal-padding', modalPaddingValue);
  root.style.setProperty('--menu-padding', menuPaddingValue);
  // 跟随主题时不写内联变量，交给样式层的模式感知默认值（appearance.css / PageTabs 兜底）。
  if (tabBarBg) root.style.setProperty('--tab-bar-bg', tabBarBg);
  else root.style.removeProperty('--tab-bar-bg');
  // 不同步 color-scheme 的话，原生滚动条与表单控件在暗色下仍是浅色。
  // 注意 color-scheme 只接受 light/dark —— 直接写 mode 时，eye 是非法值会被浏览器
  // 静默忽略并保留上一个值，表现为「切到护眼后原生滚动条还停在深色」。
  root.style.colorScheme = mode === 'dark' ? 'dark' : 'light';
}

/* ------------------------------------------------------------------ */
/* 零依赖外部 store：useSyncExternalStore + 订阅集合                     */
/* ------------------------------------------------------------------ */

const initialPersisted = readStored();
let state: ThemeState = { ...initialPersisted, mode: effectiveMode(initialPersisted) };

const listeners = new Set<() => void>();

function commit(patch: Partial<PersistedTheme>): void {
  const persisted: PersistedTheme = {
    brand: patch.brand ?? state.brand,
    mode: patch.mode ?? state.mode,
    auto: patch.auto ?? state.auto,
    palette: patch.palette ?? state.palette,
    radius: patch.radius ?? state.radius,
    font: patch.font ?? state.font,
    headerHeight: normalizeHeaderHeight(patch.headerHeight ?? state.headerHeight),
    headerLayout: normalizeHeaderLayout(patch.headerLayout ?? state.headerLayout),
    tabStyle: normalizeTabStyle(patch.tabStyle ?? state.tabStyle),
    size: normalizeThemeSize(patch.size ?? state.size),
    pageMargin: normalizePageMargin(patch.pageMargin ?? state.pageMargin),
    pagePadding: normalizePagePadding(patch.pagePadding ?? state.pagePadding),
    headerPadding: normalizeHeaderPadding(patch.headerPadding ?? state.headerPadding),
    modalPadding: normalizeModalPadding(patch.modalPadding ?? state.modalPadding),
    menuPadding: normalizeMenuPadding(patch.menuPadding ?? state.menuPadding),
    tabBarBg: normalizeTabBarBg(patch.tabBarBg ?? state.tabBarBg),
    tabBarBgTouched: patch.tabBarBgTouched ?? state.tabBarBgTouched,
  };
  applyTheme(persisted, { animate: true });
  writeStored(persisted);
  state = { ...persisted, mode: effectiveMode(persisted) };
  listeners.forEach((fn) => fn());
}

const subscribe = (notify: () => void): (() => void) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};

/** 读取当前生效主题（非响应式，命令式场景用） */
export function getTheme(): ThemeState {
  return state;
}

/** React 侧读取当前主题：值变化才触发重渲染 */
export function useTheme(): ThemeState {
  return useSyncExternalStore(subscribe, getTheme, getTheme);
}

/** 读取当前全局尺寸 */
export function useThemeSize(): ThemeSize {
  return useTheme().size;
}

export function setBrand(brand: Brand): void {
  commit({ brand });
}

/** 切换色彩风格预设（品牌色相外衣） */
export function setPalette(palette: Palette): void {
  commit({ palette });
}

/** 切换圆角档位 */
export function setRadius(radius: Radius): void {
  commit({ radius });
}

/** 切换界面字体族 */
export function setFont(font: Font): void {
  commit({ font });
}

export function setHeaderHeight(height: number): void {
  commit({ headerHeight: normalizeHeaderHeight(height) });
}

export function setHeaderLayout(layout: HeaderLayout): void {
  commit({ headerLayout: normalizeHeaderLayout(layout) });
}

/** 切换菜单标签页样式 */
export function setTabStyle(tabStyle: TabStyle): void {
  commit({ tabStyle: normalizeTabStyle(tabStyle) });
}

/** 切换全局尺寸密度 */
export function setSize(size: ThemeSize): void {
  commit({ size: normalizeThemeSize(size) });
}

/** 切换页面外边距（px） */
export function setPageMargin(margin: number): void {
  commit({ pageMargin: normalizePageMargin(margin) });
}

/** 切换页面内边距（px） */
export function setPagePadding(padding: number): void {
  commit({ pagePadding: normalizePagePadding(padding) });
}

/** 切换页头水平内边距（px） */
export function setHeaderPadding(padding: number): void {
  commit({ headerPadding: normalizeHeaderPadding(padding) });
}

/** 切换菜单标签页背景颜色（传空串=跟随主题） */
export function setTabBarBg(bg: string): void {
  commit({ tabBarBg: normalizeTabBarBg(bg), tabBarBgTouched: true });
}

/** 切换弹窗主体内边距（px） */
export function setModalPadding(padding: number): void {
  commit({ modalPadding: normalizeModalPadding(padding) });
}

/** 切换菜单项内边距（px） */
export function setMenuPadding(padding: number): void {
  commit({ menuPadding: normalizeMenuPadding(padding) });
}

/** 统一内边距预设联动 */
export function setUnifiedPadding(preset: 'compact' | 'default' | 'loose'): void {
  if (preset === 'compact') {
    commit({ pagePadding: 14, headerPadding: 12, modalPadding: 16, menuPadding: 8 });
  } else if (preset === 'loose') {
    commit({ pagePadding: 28, headerPadding: 24, modalPadding: 26, menuPadding: 16 });
  } else {
    commit({
      pagePadding: DEFAULTS.pagePadding,
      headerPadding: DEFAULTS.headerPadding,
      modalPadding: DEFAULTS.modalPadding,
      menuPadding: DEFAULTS.menuPadding,
    });
  }
}

/** 恢复全部外观设置为默认值（色彩预设/圆角/字体/标签栏/全局尺寸/内外边距/标签背景，不影响明暗模式选择） */
export function resetAppearance(): void {
  commit({
    palette: DEFAULTS.palette,
    radius: DEFAULTS.radius,
    font: DEFAULTS.font,
    headerHeight: DEFAULTS.headerHeight,
    headerLayout: DEFAULTS.headerLayout,
    tabStyle: DEFAULTS.tabStyle,
    size: DEFAULTS.size,
    pageMargin: DEFAULTS.pageMargin,
    pagePadding: DEFAULTS.pagePadding,
    headerPadding: DEFAULTS.headerPadding,
    modalPadding: DEFAULTS.modalPadding,
    menuPadding: DEFAULTS.menuPadding,
    tabBarBg: DEFAULTS.tabBarBg,
    tabBarBgTouched: DEFAULTS.tabBarBgTouched,
  });
}

/** 显式选择模式（浅/深/护眼）：auto 关闭（用户选择优先于系统） */
export function setMode(mode: Mode): void {
  commit({ mode, auto: false });
}

/** 按 MODES 顺序循环：浅 → 深 → 护眼 → 浅。三档模式下"切换"不再是二元反转。 */
export function toggleMode(): void {
  const next = MODES[(MODES.indexOf(state.mode) + 1) % MODES.length];
  commit({ mode: next, auto: false });
}

/** 重新交给系统偏好决定 */
export function followSystem(follow: boolean): void {
  commit({ auto: follow });
}

/**
 * 订阅主题变化（如图表组件需要按主题重建 option 时）。
 * 返回取消订阅函数——使用方必须在卸载时调用，否则切主题会累积回调。
 */
export function subscribeTheme(listener: (state: ThemeState) => void): () => void {
  const wrapped = (): void => listener(state);
  listeners.add(wrapped);
  listener(state);
  return () => listeners.delete(wrapped);
}

/** 读取当前生效主题的原始色值，供 canvas / SVG 这类拿不到工具类的地方使用 */
export function tokenColor(name: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  return /^\d+\s+\d+\s+\d+/.test(value) ? `rgb(${value.replace(/\s+/g, ' ')})` : value;
}

if (typeof window !== 'undefined') {
  // 应用已持久化的主题（幂等；SSR 环境跳过）
  applyTheme(state);

  if (window.matchMedia) {
    // 系统偏好变化只在 auto 下才影响我们，非 auto 时监听器直接跳过，避免覆盖用户选择
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      // 这里带动效：系统切暗色时页面同样是「用户看得见的明暗切换」，不该硬切
      if (state.auto) applyTheme(state, { animate: true });
    });
  }
}
