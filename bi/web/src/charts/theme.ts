/**
 * 大屏图表主题（DOC-05 §12/§14.3）——ECharts 取色的唯一来源，组件内禁止硬编码颜色。
 * 大屏主题独立于后台主题：由 screen.theme（dark|light）决定，与用户选择的后台品牌/明暗互不影响。
 */

export type ScreenThemeMode = 'dark' | 'light';

export interface ChartTheme {
  /** 主文字（轴标签、图例） */
  textColor: string;
  /** 次要文字（轴名） */
  subText_color: string;
  /** 轴线/分割线 */
  axisLine: string;
  splitLine: string;
  /** 系列色板（§12.2 数据色板，顺序即优先级） */
  palette: string[];
  /** 提示框背景/边框 */
  tooltipBg: string;
  tooltipBorder: string;
}

/** §12.2 数据色板：暗底高饱和，浅色模式沿用（§8.4 已核对对比度的组合） */
const PALETTE = ['#4dd0e1', '#6ee7b7', '#fbbf77', '#8ab4f8', '#f368a0', '#94d67a'];

const DARK: ChartTheme = {
  textColor: '#e6edf7',
  subText_color: '#8fa3bf',
  axisLine: 'rgba(46, 70, 104, 0.9)',
  splitLine: 'rgba(46, 70, 104, 0.55)',
  palette: PALETTE,
  tooltipBg: 'rgba(17, 30, 52, 0.92)',
  tooltipBorder: 'rgba(46, 70, 104, 0.9)',
};

const LIGHT: ChartTheme = {
  textColor: '#243342',
  subText_color: '#5c6b7d',
  axisLine: 'rgba(160, 172, 188, 0.9)',
  splitLine: 'rgba(160, 172, 188, 0.45)',
  palette: PALETTE,
  tooltipBg: 'rgba(255, 255, 255, 0.96)',
  tooltipBorder: 'rgba(160, 172, 188, 0.9)',
};

export function getChartTheme(mode: ScreenThemeMode): ChartTheme {
  return mode === 'light' ? LIGHT : DARK;
}
