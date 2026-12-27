/**
 * 全局外观与主题状态管理（Zustand useThemeStore）
 *
 * 双向同步：与 chestnut 组件库内核保持联动，CSS 变量与 HTML data-* 属性驱动
 */
import { create } from 'zustand';
import {
  applyTheme,
  getTheme,
  resetAppearance as chestnutResetAppearance,
  setBrand as chestnutSetBrand,
  setFont as chestnutSetFont,
  setHeaderHeight as chestnutSetHeaderHeight,
  setHeaderLayout as chestnutSetHeaderLayout,
  setHeaderPadding as chestnutSetHeaderPadding,
  setMenuPadding as chestnutSetMenuPadding,
  setModalPadding as chestnutSetModalPadding,
  setMode as chestnutSetMode,
  setPageMargin as chestnutSetPageMargin,
  setPagePadding as chestnutSetPagePadding,
  setPalette as chestnutSetPalette,
  setRadius as chestnutSetRadius,
  setSize as chestnutSetSize,
  setTabBarBg as chestnutSetTabBarBg,
  setTabStyle as chestnutSetTabStyle,
  setUnifiedPadding as chestnutSetUnifiedPadding,
  subscribeTheme,
  toggleMode as chestnutToggleMode,
  followSystem as chestnutFollowSystem,
  type Brand,
  type Font,
  type HeaderLayout,
  type Mode,
  type Palette,
  type Radius,
  type TabStyle,
  type ThemeSize,
  type ThemeState,
} from 'chestnut';

/** 支持别名映射：rounded -> smooth, underline -> line */
export type ExtendedTabStyle = TabStyle | 'rounded' | 'underline';
export type ExtendedThemeSize = ThemeSize | 'compact' | 'default' | 'relaxed';

function mapTabStyle(s: ExtendedTabStyle): TabStyle {
  if (s === 'rounded') return 'smooth';
  if (s === 'underline') return 'line';
  return s;
}

function mapThemeSize(s: ExtendedThemeSize): ThemeSize {
  if (s === 'compact') return 'sm';
  if (s === 'default') return 'md';
  if (s === 'relaxed') return 'lg';
  return s;
}

export interface ThemeStoreState extends ThemeState {
  setMode: (mode: Mode) => void;
  toggleMode: () => void;
  followSystem: (follow?: boolean) => void;
  setBrand: (brand: Brand) => void;
  setPalette: (palette: Palette) => void;
  setRadius: (radius: Radius) => void;
  setFont: (font: Font) => void;
  setHeaderHeight: (height: number) => void;
  setHeaderLayout: (layout: HeaderLayout) => void;
  setTabStyle: (style: ExtendedTabStyle) => void;
  setTabBarBg: (color: string) => void;
  setSize: (size: ExtendedThemeSize) => void;
  setPageMargin: (margin: number) => void;
  setPagePadding: (padding: number) => void;
  setHeaderPadding: (padding: number) => void;
  setModalPadding: (padding: number) => void;
  setMenuPadding: (padding: number) => void;
  setUnifiedPadding: (preset: 'compact' | 'default' | 'relaxed') => void;
  resetAppearance: () => void;
}

export const useThemeStore = create<ThemeStoreState>((set) => ({
  ...getTheme(),

  setMode(mode) {
    chestnutSetMode(mode);
    set({ ...getTheme() });
  },

  toggleMode() {
    chestnutToggleMode();
    set({ ...getTheme() });
  },

  followSystem(follow = true) {
    chestnutFollowSystem(follow);
    set({ ...getTheme() });
  },

  setBrand(brand) {
    chestnutSetBrand(brand);
    set({ ...getTheme() });
  },

  setPalette(palette) {
    chestnutSetPalette(palette);
    set({ ...getTheme() });
  },

  setRadius(radius) {
    chestnutSetRadius(radius);
    set({ ...getTheme() });
  },

  setFont(font) {
    chestnutSetFont(font);
    set({ ...getTheme() });
  },

  setHeaderHeight(height) {
    chestnutSetHeaderHeight(height);
    set({ ...getTheme() });
  },

  setHeaderLayout(layout) {
    chestnutSetHeaderLayout(layout);
    set({ ...getTheme() });
  },

  setTabStyle(style) {
    chestnutSetTabStyle(mapTabStyle(style));
    set({ ...getTheme() });
  },

  setTabBarBg(color) {
    chestnutSetTabBarBg(color);
    set({ ...getTheme() });
  },

  setSize(size) {
    chestnutSetSize(mapThemeSize(size));
    set({ ...getTheme() });
  },

  setPageMargin(margin) {
    chestnutSetPageMargin(margin);
    set({ ...getTheme() });
  },

  setPagePadding(padding) {
    chestnutSetPagePadding(padding);
    set({ ...getTheme() });
  },

  setHeaderPadding(padding) {
    chestnutSetHeaderPadding(padding);
    set({ ...getTheme() });
  },

  setModalPadding(padding) {
    chestnutSetModalPadding(padding);
    set({ ...getTheme() });
  },

  setMenuPadding(padding) {
    chestnutSetMenuPadding(padding);
    set({ ...getTheme() });
  },

  setUnifiedPadding(preset) {
    const mapped = preset === 'relaxed' ? 'loose' : preset;
    chestnutSetUnifiedPadding(mapped);
    set({ ...getTheme() });
  },

  resetAppearance() {
    chestnutResetAppearance();
    set({ ...getTheme() });
  },
}));

// 监听 chestnut 内部的主题变更（例如 ThemeSettingsDrawer 触发）
subscribeTheme(() => {
  useThemeStore.setState({ ...getTheme() });
});

export { applyTheme, getTheme };
