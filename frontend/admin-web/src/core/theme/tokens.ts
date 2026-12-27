/**
 * 主题与外观设计变量规范常量
 */
export {
  BRANDS,
  BRAND_LABEL,
  FONTS,
  FONT_LABEL,
  HEADER_HEIGHT_DEFAULT,
  HEADER_HEIGHT_MAX,
  HEADER_HEIGHT_MIN,
  HEADER_LAYOUTS,
  HEADER_PADDING_DEFAULT,
  HEADER_PADDING_MAX,
  HEADER_PADDING_MIN,
  MODES,
  PALETTES,
  PALETTE_LABEL,
  RADII,
  MODAL_PADDING_DEFAULT,
  MODAL_PADDING_MAX,
  MODAL_PADDING_MIN,
  MENU_PADDING_DEFAULT,
  MENU_PADDING_MAX,
  MENU_PADDING_MIN,
  PAGE_MARGIN_DEFAULT,
  PAGE_MARGIN_MAX,
  PAGE_MARGIN_MIN,
  PAGE_PADDING_DEFAULT,
  PAGE_PADDING_MAX,
  PAGE_PADDING_MIN,
  TAB_BAR_BG_DEFAULT,
  TAB_STYLES,
  TAB_STYLE_DEFAULT,
  TAB_STYLE_LABEL,
  THEME_SIZES,
  THEME_SIZE_DEFAULT,
  THEME_SIZE_LABEL,
} from 'chestnut';

export type {
  Brand,
  Font,
  HeaderLayout,
  Mode,
  Palette,
  PersistedTheme,
  Radius,
  TabStyle,
  ThemeSize,
  ThemeState,
} from 'chestnut';

import type { Radius } from 'chestnut';

export const RADIUS_LABEL: Record<Radius, string> = {
  none: '直角',
  subtle: '微圆',
  medium: '中圆',
  large: '默认',
};
