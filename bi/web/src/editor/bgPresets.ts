/**
 * 内置大屏背景图预选（FR-DSN 画布外观）。
 * 资源为 public/bg/presets 下的 SVG：矢量无级缩放、单文件仅 1~2KB，
 * 随前端构建内嵌进单二进制分发，运行时以绝对路径直接引用。
 * fallback 是各款的主色调，用于缩略图加载前的占位。
 */
export interface BgPreset {
  key: string;
  label: string;
  /** 大屏画布 1920×1080 下的实际引用地址 */
  url: string;
  fallback: string;
}

export const BG_PRESETS: BgPreset[] = [
  { key: 'dark-grid', label: '深蓝网格', url: '/bg/presets/dark-grid.svg', fallback: '#0b1a33' },
  { key: 'tech-corner', label: '科技角光', url: '/bg/presets/tech-corner.svg', fallback: '#081226' },
  { key: 'aurora', label: '极光波纹', url: '/bg/presets/aurora.svg', fallback: '#061428' },
  { key: 'dots', label: '粒子点阵', url: '/bg/presets/dots.svg', fallback: '#091628' },
  { key: 'contour', label: '声波等高线', url: '/bg/presets/contour.svg', fallback: '#071224' },
  { key: 'nebula', label: '紫色星云', url: '/bg/presets/nebula.svg', fallback: '#0d0a26' },
  { key: 'horizon', label: '地平线光弧', url: '/bg/presets/horizon.svg', fallback: '#040d1c' },
  { key: 'light-minimal', label: '浅色简约', url: '/bg/presets/light-minimal.svg', fallback: '#eef2f9' },
];
