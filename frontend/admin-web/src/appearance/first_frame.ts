/**
 * 首帧无闪烁内联脚本生成器与执行器（Zero-Flicker Bootstrapping）
 *
 * 在 HTML <head> 中内联同步执行，从 localStorage 读取配置并注入 document.documentElement，
 * 消除 React 水合与加载完成前的任何跳色或布局跳动。
 */

export function getFirstFrameScript(): string {
  return `(function () {
  var MODES = ['light', 'dark', 'eye'];
  var BRANDS = ['blue', 'orange', 'pink'];
  var PALETTES = ['default', 'violet', 'teal', 'rose', 'amber', 'cyan'];
  var RADII = ['none', 'subtle', 'medium', 'large'];
  var FONTS = ['sans', 'serif'];
  var HEADER_LAYOUTS = ['segmented', 'continuous'];
  var TAB_STYLES = ['card', 'smooth', 'line', 'capsule', 'flat'];
  var THEME_SIZES = ['sm', 'md', 'lg'];
  var saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('chestnut.theme') || '{}');
  } catch (e) {
    saved = {};
  }
  var pick = function (list, value, fallback) {
    return list.indexOf(value) >= 0 ? value : fallback;
  };
  var headerHeight = Number(saved.headerHeight);
  if (!Number.isFinite(headerHeight)) headerHeight = 56;
  headerHeight = Math.max(44, Math.min(80, Math.round(headerHeight)));
  var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  var auto = saved.auto === undefined ? true : saved.auto === true;
  var mode = auto ? (prefersDark ? 'dark' : 'light') : pick(MODES, saved.mode, 'light');
  var root = document.documentElement;
  root.dataset.brand = pick(BRANDS, saved.brand, 'blue');
  root.dataset.mode = mode;
  root.dataset.palette = pick(PALETTES, saved.palette, 'default');
  root.dataset.radius = pick(RADII, saved.radius, 'large');
  root.dataset.font = pick(FONTS, saved.font, 'sans');
  root.dataset.headerLayout = pick(HEADER_LAYOUTS, saved.headerLayout, 'segmented');
  root.dataset.tabStyle = pick(TAB_STYLES, saved.tabStyle, 'card');
  root.dataset.size = pick(THEME_SIZES, saved.size, 'md');
  var pageMargin = Number(saved.pageMargin);
  if (!Number.isFinite(pageMargin)) pageMargin = 16;
  pageMargin = Math.max(0, Math.min(32, Math.round(pageMargin)));
  var pagePadding = Number(saved.pagePadding);
  if (!Number.isFinite(pagePadding)) pagePadding = 20;
  pagePadding = Math.max(0, Math.min(40, Math.round(pagePadding)));
  var headerPadding = Number(saved.headerPadding);
  if (!Number.isFinite(headerPadding)) headerPadding = 20;
  headerPadding = Math.max(8, Math.min(32, Math.round(headerPadding)));
  var modalPadding = Number(saved.modalPadding);
  if (!Number.isFinite(modalPadding)) modalPadding = 20;
  modalPadding = Math.max(12, Math.min(32, Math.round(modalPadding)));
  var menuPadding = Number(saved.menuPadding);
  if (!Number.isFinite(menuPadding)) menuPadding = 12;
  menuPadding = Math.max(6, Math.min(20, Math.round(menuPadding)));
  // 仅在用户主动设置过标签栏背景时才写内联变量；否则交给样式层的模式感知默认值
  // （历史版本默认写死 #ffffff，深色/护眼下会出现白条）。
  var tabBarBg = saved.tabBarBgTouched === true && typeof saved.tabBarBg === 'string' ? saved.tabBarBg.trim() : '';
  root.style.setProperty('--h-header', headerHeight + 'px');
  root.style.setProperty('--page-margin', pageMargin + 'px');
  root.style.setProperty('--page-padding', pagePadding + 'px');
  root.style.setProperty('--header-padding', headerPadding + 'px');
  root.style.setProperty('--modal-padding', modalPadding + 'px');
  root.style.setProperty('--menu-padding', menuPadding + 'px');
  if (tabBarBg) root.style.setProperty('--tab-bar-bg', tabBarBg);
  root.style.colorScheme = mode === 'dark' ? 'dark' : 'light';
})();`;
}

export function applyFirstFrameTheme(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const script = document.createElement('script');
  script.textContent = getFirstFrameScript();
  document.head.appendChild(script);
  document.head.removeChild(script);
}
