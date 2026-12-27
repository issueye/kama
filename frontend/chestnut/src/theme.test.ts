import { describe, expect, it } from 'vitest';
import {
  HEADER_HEIGHT_DEFAULT,
  HEADER_HEIGHT_MAX,
  HEADER_HEIGHT_MIN,
  HEADER_LAYOUT_DEFAULT,
  HEADER_PADDING_DEFAULT,
  HEADER_PADDING_MAX,
  HEADER_PADDING_MIN,
  MENU_PADDING_DEFAULT,
  MENU_PADDING_MAX,
  MENU_PADDING_MIN,
  MODAL_PADDING_DEFAULT,
  MODAL_PADDING_MAX,
  MODAL_PADDING_MIN,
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
  getTheme,
  normalizeHeaderHeight,
  normalizeHeaderLayout,
  normalizeHeaderPadding,
  normalizeMenuPadding,
  normalizeModalPadding,
  normalizePageMargin,
  normalizePagePadding,
  normalizeTabBarBg,
  normalizeTabStyle,
  normalizeThemeSize,
  setHeaderPadding,
  setUnifiedPadding,
} from './theme';

describe('header appearance preferences', () => {
  it('uses the approved defaults', () => {
    expect(HEADER_HEIGHT_DEFAULT).toBe(56);
    expect(HEADER_LAYOUT_DEFAULT).toBe('segmented');
  });

  it('normalizes height to an integer within bounds', () => {
    expect(normalizeHeaderHeight(44)).toBe(44);
    expect(normalizeHeaderHeight(80)).toBe(80);
    expect(normalizeHeaderHeight(43)).toBe(44);
    expect(normalizeHeaderHeight(81)).toBe(80);
    expect(normalizeHeaderHeight(59.6)).toBe(60);
    expect(normalizeHeaderHeight('64')).toBe(64);
    expect(normalizeHeaderHeight('64px')).toBe(56);
    expect(normalizeHeaderHeight(Number.NaN)).toBe(56);
    expect(normalizeHeaderHeight(Number.POSITIVE_INFINITY)).toBe(56);
  });

  it('rejects unknown layout values', () => {
    expect(normalizeHeaderLayout('segmented')).toBe('segmented');
    expect(normalizeHeaderLayout('continuous')).toBe('continuous');
    expect(normalizeHeaderLayout('unknown')).toBe('segmented');
  });

  it('exports the approved range', () => {
    expect([HEADER_HEIGHT_MIN, HEADER_HEIGHT_MAX]).toEqual([44, 80]);
  });
});

describe('tabStyle and size appearance preferences', () => {
  it('uses the approved defaults', () => {
    expect(TAB_STYLE_DEFAULT).toBe('card');
    expect(THEME_SIZE_DEFAULT).toBe('md');
    expect(TAB_STYLES).toEqual(['card', 'smooth', 'line', 'capsule', 'flat']);
    expect(THEME_SIZES).toEqual(['sm', 'md', 'lg']);
  });

  it('normalizes tabStyle and rejects unknown values', () => {
    expect(normalizeTabStyle('card')).toBe('card');
    expect(normalizeTabStyle('smooth')).toBe('smooth');
    expect(normalizeTabStyle('line')).toBe('line');
    expect(normalizeTabStyle('capsule')).toBe('capsule');
    expect(normalizeTabStyle('flat')).toBe('flat');
    expect(normalizeTabStyle('unknown')).toBe('card');
    expect(normalizeTabStyle(null)).toBe('card');
  });

  it('normalizes theme size and rejects unknown values', () => {
    expect(normalizeThemeSize('sm')).toBe('sm');
    expect(normalizeThemeSize('md')).toBe('md');
    expect(normalizeThemeSize('lg')).toBe('lg');
    expect(normalizeThemeSize('xl')).toBe('md');
    expect(normalizeThemeSize(undefined)).toBe('md');
  });

  it('provides human readable labels for all tab styles and sizes', () => {
    for (const style of TAB_STYLES) {
      expect(TAB_STYLE_LABEL[style]).toBeTruthy();
    }
    for (const size of THEME_SIZES) {
      expect(THEME_SIZE_LABEL[size]).toBeTruthy();
    }
  });
});

describe('page margin, padding and tab bar bg preferences', () => {
  it('uses the approved defaults', () => {
    expect(PAGE_MARGIN_DEFAULT).toBe(16);
    expect(PAGE_PADDING_DEFAULT).toBe(20);
    // 默认「跟随主题」：空串表示不写内联变量，由样式层按模式取值
    expect(TAB_BAR_BG_DEFAULT).toBe('');
    expect([PAGE_MARGIN_MIN, PAGE_MARGIN_MAX]).toEqual([0, 32]);
    expect([PAGE_PADDING_MIN, PAGE_PADDING_MAX]).toEqual([0, 40]);
  });

  it('normalizes page margin within bounds', () => {
    expect(normalizePageMargin(16)).toBe(16);
    expect(normalizePageMargin(0)).toBe(0);
    expect(normalizePageMargin(32)).toBe(32);
    expect(normalizePageMargin(-5)).toBe(0);
    expect(normalizePageMargin(40)).toBe(32);
    expect(normalizePageMargin('24')).toBe(24);
    expect(normalizePageMargin(Number.NaN)).toBe(16);
  });

  it('normalizes page padding within bounds', () => {
    expect(normalizePagePadding(20)).toBe(20);
    expect(normalizePagePadding(0)).toBe(0);
    expect(normalizePagePadding(40)).toBe(40);
    expect(normalizePagePadding(-10)).toBe(0);
    expect(normalizePagePadding(50)).toBe(40);
    expect(normalizePagePadding('28')).toBe(28);
    expect(normalizePagePadding(undefined)).toBe(20);
  });

  it('normalizes tab bar background color', () => {
    expect(normalizeTabBarBg('#ffffff')).toBe('#ffffff');
    expect(normalizeTabBarBg('#f4f5f6')).toBe('#f4f5f6');
    expect(normalizeTabBarBg('transparent')).toBe('transparent');
    // 空值一律回落到「跟随主题」（空串），不再回落纯白 —— 否则深色模式下会出现白条
    expect(normalizeTabBarBg('')).toBe('');
    expect(normalizeTabBarBg('   ')).toBe('');
    expect(normalizeTabBarBg(null)).toBe('');
  });

  it('normalizes header, modal, and menu padding within bounds', () => {
    expect(HEADER_PADDING_DEFAULT).toBe(20);
    expect(MODAL_PADDING_DEFAULT).toBe(20);
    expect(MENU_PADDING_DEFAULT).toBe(12);
    expect([HEADER_PADDING_MIN, HEADER_PADDING_MAX]).toEqual([8, 32]);
    expect([MODAL_PADDING_MIN, MODAL_PADDING_MAX]).toEqual([12, 32]);
    expect([MENU_PADDING_MIN, MENU_PADDING_MAX]).toEqual([6, 20]);

    expect(normalizeHeaderPadding(20)).toBe(20);
    expect(normalizeHeaderPadding(4)).toBe(8);
    expect(normalizeHeaderPadding(45)).toBe(32);
    expect(normalizeHeaderPadding('18')).toBe(18);

    expect(normalizeModalPadding(20)).toBe(20);
    expect(normalizeModalPadding(10)).toBe(12);
    expect(normalizeModalPadding(35)).toBe(32);
    expect(normalizeModalPadding('24')).toBe(24);

    expect(normalizeMenuPadding(12)).toBe(12);
    expect(normalizeMenuPadding(4)).toBe(6);
    expect(normalizeMenuPadding(25)).toBe(20);
    expect(normalizeMenuPadding('16')).toBe(16);
  });

  it('applies unified padding presets across page, header, modal, and menu', () => {
    setUnifiedPadding('compact');
    let current = getTheme();
    expect(current.pagePadding).toBe(14);
    expect(current.headerPadding).toBe(12);
    expect(current.modalPadding).toBe(16);
    expect(current.menuPadding).toBe(8);

    setUnifiedPadding('loose');
    current = getTheme();
    expect(current.pagePadding).toBe(28);
    expect(current.headerPadding).toBe(24);
    expect(current.modalPadding).toBe(26);
    expect(current.menuPadding).toBe(16);

    setUnifiedPadding('default');
    current = getTheme();
    expect(current.pagePadding).toBe(20);
    expect(current.headerPadding).toBe(20);
    expect(current.modalPadding).toBe(20);
    expect(current.menuPadding).toBe(12);

    setHeaderPadding(26);
    expect(getTheme().headerPadding).toBe(26);
    setHeaderPadding(20);
  });
});
