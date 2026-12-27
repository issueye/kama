import { memo } from 'react';

/**
 * 内置图标（无第三方图标库）。
 * 24×24 线性图标，统一 stroke 描边，跟随 currentColor；name 与后端 PermissionNode.icon 字段一一对应。
 * 新增图标只需在 PATHS 中补一条；未命中的 name 会渲染 Menu 并给出 console 提示（避免白屏）。
 * PATHS 存原始 path d 字符串（不再是 JSX 元素），便于大屏图标组件库（widgets/impl/icon/library.ts）
 * 经 ICON_PATHS 零拷贝复用同一份图形数据、导出自包含 SVG 文件。
 */

/** 图标名 → SVG path d 字符串（24×24 viewBox），用当前颜色描边 */
const PATHS = {
  /* ---------- 导航 / 系统 ---------- */
  dashboard: 'M4 13h6V4H4v9Zm10 7h6v-9h-6v9ZM4 20h6v-4H4v4ZM14 11h6V4h-6v7Z',
  home: 'M4 10.5 12 4l8 6.5M6 9.5V20h12V9.5',
  menu: 'M4 7h16M4 12h16M4 17h16',
  'menu-fold': 'M4 6h16M4 18h16M11 12h9m-9 0 3-3m-3 3 3 3',
  'menu-unfold': 'M4 6h16M4 18h16M13 12h8m-8 0 -3-3m3 3 -3 3',
  settings: 'M4 7h4m4 0h8M4 17h8m4 0h4M14 4.5v5M10 14.5v5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  users: 'M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 8a6 6 0 0 1 12 0m2-13a3.5 3.5 0 0 1 0 7m1 1a6 6 0 0 1 5 6',
  role: 'M5 6h14v14H5zM9 10h6M9 14h4',
  shield: 'M12 3.5 5.5 6v6c0 4 2.8 6.8 6.5 8.5 3.7-1.7 6.5-4.5 6.5-8.5V6L12 3.5Z',
  permission: 'M8 10V7.5a4 4 0 0 1 8 0V10m-9.5 0h11v10h-11z',
  lock: 'M7.5 10V7.5a4.5 4.5 0 0 1 9 0V10M6.5 10h11v10h-11zM12 14v2.5',
  unlock: 'M7.5 10V7.5a4.5 4.5 0 0 1 8.8-1.3M6.5 10h11v10h-11zM12 14v2.5',
  logout: 'M15 5h4v14h-4M11 12H3m0 0 3.5-3.5M3 12l3.5 3.5',
  eye: 'M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12S18 17.5 12 17.5 2.5 12 2.5 12Zm9.5 2.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z',
  'eye-off': 'M4 4l16 16M9.8 6.9A9.6 9.6 0 0 1 12 6.5c6 0 9.5 5.5 9.5 5.5a17 17 0 0 1-2.7 3.2M6.4 8.6A16.6 16.6 0 0 0 2.5 12S6 17.5 12 17.5c1 0 2-.15 2.9-.4M10.2 10.4a2.2 2.2 0 0 0 3 3',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4',
  refresh: 'M20 11a8 8 0 1 0-2.4 6.1M20 5v6h-6',
  rotate: 'M20 11a8 8 0 1 0-2.3 5.9M20 5v5h-5M4 13a8 8 0 1 0 2.3 5.9M4 19v-5h5',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M5 13l4.5 4.5L19 7',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  edit: 'M4 20h4l11-11-4-4L4 16v4Zm11-15 4 4',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M11 11v5m2-5v5',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  download: 'M12 4v11m0 0-4-4m4 4 4-4M4 19h16',
  upload: 'M12 20V9m0 0-4 4m4-4 4 4M4 5h16',
  filter: 'M4 6h16l-6 7v6l-4-2v-4L4 6Z',
  'chevron-up': 'M6 14.5 12 8.5l6 6',
  'chevron-down': 'M6 9.5 12 15.5l6-6',
  'chevron-left': 'M14.5 6 8.5 12l6 6',
  'chevron-right': 'M9.5 6 15.5 12l-6 6',
  'arrow-left': 'M20 12H4m0 0 6-6m-6 6 6 6',
  'arrow-right': 'M4 12h16m0 0-6-6m6 6-6 6',
  'external-link': 'M14 5h5v5M19 5l-8 8M18 13v6H5V6h6',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v.01M12 11v6',
  warning: 'M12 4 3 20h18L12 4Zm0 6v5m0 3v.01',
  error: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-3.5-11.5 7 7m0-7-7 7',
  success: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-4-9.2 3 3 5.2-5.4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13.5V12l3.5 2.2',
  save: 'M5 5h11l3 3v11H5zM8 5v5h7V5M9 14h6v5H9z',
  link: 'M9.5 14.5 14.5 9.5M7 12l-2 2a3.5 3.5 0 0 0 5 5l2-2m4.9-6.9 2-2a3.5 3.5 0 0 0-5-5l-2 2',
  'grid': 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  title: 'M5 6h14M12 6v13m-3.5 0h7',
  license: 'M8 11V7.5a4 4 0 0 1 8 0V11M5.5 11h13v9.5h-13zM12 14.5v2.5',
  key: 'M14.5 9.5a5 5 0 1 0-9.4 2.4L3 14v3h3l2.1-2.1A5 5 0 0 0 14.5 9.5ZM8 12h.01',
  audit: 'M6 2.5h9L19 6.5v15H6zM9 11h6M9 15h6M9 19h4',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  'fullscreen': 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5',
  'fullscreen-exit': 'M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5',
  drag: 'M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01',
  /* ---------- BI / 数据 ---------- */
  database: 'M12 8.5c4.1 0 7.5-1 7.5-2.25S16.1 4 12 4 4.5 5 4.5 6.25 7.9 8.5 12 8.5Zm-7.5 0v7c0 1.24 3.4 2.25 7.5 2.25s7.5-1.01 7.5-2.25v-7m-15 3.5c0 1.24 3.4 2.25 7.5 2.25s7.5-1.01 7.5-2.25',
  datasource: 'M6 5.5h12v4H6zM6 13.5h12v5H6M9 7.5h.01M9 16h.01M15 16h.01',
  dataset: 'M5 5h9l5 5v9H5zM14 5v5h5M8 13h8M8 16h5',
  sql: 'M7 8h4a2.5 2.5 0 0 1 0 5H7v-5Zm0 5v3m5-13 2 4m0-4-2 4m8 6-2 4m0-4 2 4',
  api: 'M8 5 3 12l5 7m8-14 5 7-5 7m-4-16-2 18',
  chart: 'M4 20V6m0 14h16M8 20v-6m4 6V9m4 11v-4',
  line: 'M4 18 9 11l3.5 3.5L20 6m0 0h-4m4 0v4',
  bar: 'M5 20V9m5 11V4m5 16v-7m5 7V7',
  pie: 'M12 4a8 8 0 1 0 8 8h-8V4Zm2-1.7A8 8 0 0 1 19.7 10H14V2.3Z',
  area: 'M4 18 9 10l4 4 7-8v12z',
  scatter: 'M4 20V5m0 15h15M8 16h.01M11 12h.01M14 15h.01M16 9h.01M19 11h.01',
  radar: 'M12 4l7 5-2.6 8.5H7.6L5 9l7-5Zm0 0v13.5M12 12l4.9-3M12 12 7.1 9m4.9 3 4.4 5.5M12 12 7.6 17.5',
  gauge: 'M5 18a8 8 0 1 1 14 0M12 18l4-6',
  funnel: 'M4 6h16l-6 7v6l-4-2v-4L4 6Z',
  ranking: 'M5 20V8m5 12V4m5 16v-7m5 7V10',
  table: 'M4 6h16v13H4zM4 11h16M4 15.5h16M10 6v13',
  stat: 'M4 19h16M6 16V9m4 7V6m4 10v-5m4 5V8',
  indicator: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-11v3.5m0 3h.01',
  kpi: 'M5 5h14v14H5zM8 14l3-3 2 2 3.5-4.5',
  text: 'M5 6h14M9 6v13m6-13v13M7 19h4m2 0h4',
  time: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5.2l3.4 2',
  calendar: 'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Zm0 4h16M8 2v3m8-3v3',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5h.01',
  video: 'M4 5h16v14H4zM4 15l5-4.5L14 15M10.5 9.5h.01M16 9l4-2.5v11L16 15',
  horn: 'M4 10.5v3l9 3.5V7l-9 3.5ZM16 9a4.5 4.5 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11M13 7v10',
  iframe: 'M4 5h16v14H4zM8 9.5 5.5 12 8 14.5m8-5L18.5 12 16 14.5M13 8l-2 8',
  border: 'M5 5h14v14H5zM8 8h8v8H8z',
  decoration: 'M12 3.5 13.9 8l4.6.4-3.5 3.1 1.1 4.5L12 13.6 7.9 16 9 11.5 5.5 8.4 10.1 8 12 3.5Z',
  screen: 'M3 5h18v11H3zM8 20h8m-4-4v4',
  layout: 'M4 5h16v14H4zM4 10h16M10 10v9',
  preview: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Zm9 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  publish: 'M12 20V6m0 0-5 5m5-5 5 5M5 4h14',
  template: 'M4 4h16v16H4zM4 9h16M9 9v11',
  color: 'M12 20a8 8 0 1 1 0-16c4.4 0 8 2.9 8 6.4 0 2.4-2 3.6-4 3.6h-1.6c-1 0-1.7.7-1.7 1.6 0 .4.2.7.2 1.1 0 .8-.6 1.3-1.4 1.3ZM8 10h.01M11 8h.01M14.5 8.5h.01',
  layer: 'm12 4 8 4-8 4-8-4 8-4Zm-8 8 8 4 8-4m-16 4 8 4 8-4',
  layers: 'm12 4 8 4-8 4-8-4 8-4Zm-8 8 8 4 8-4m-16 4 8 4 8-4',
  heading: 'M5 6h14M12 6v13m-3.5 0h7',
  loader: 'M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M5.6 18.4l2.1-2.1m8.6-8.6 2.1-2.1',
  tag: 'M20.6 13 13 20.6a2 2 0 0 1-2.8 0L3.4 13.8A2 2 0 0 1 3 12.4V4a1 1 0 0 1 1-1h8.4a2 2 0 0 1 1.4.6l6.8 6.8a2 2 0 0 1 0 2.6ZM7.5 7.5h.01',
  folder: 'M4 6h5l2 2.5h9V19H4z',
  param: 'M6 6h12M6 12h12M6 18h12M9 3.5v5M15 9.5v5M9 15.5v5',
  tree: 'M5 5h6v4H5zM13 15h6v4h-6zM5 15h6M8 9v6m5 0h-2m2 0v-3h3',
} as const;

export type IconName = keyof typeof PATHS;

/** 后端 icon 字段可能为空或写了未收录的名字，这里兜底一个通用图标 */
const FALLBACK: IconName = 'menu';

export interface IconProps {
  /** 图标名，与后端 PermissionNode.icon / 组件配置里的 icon 字段对应 */
  name: string;
  /** 尺寸（px），默认 16 */
  size?: number;
  /** 描边宽度 */
  strokeWidth?: number;
  className?: string;
  /** 旋转动画（加载中场景） */
  spin?: boolean;
  /** 无障碍：有文本语境时传空串标记为装饰性图标 */
  'aria-label'?: string;
}

export const Icon = memo(function Icon({ name, size = 16, strokeWidth = 1.7, className, spin, 'aria-label': ariaLabel }: IconProps) {
  const known = name in PATHS;
  if (!known && import.meta.env.DEV) {
    // 后端 icon 字段拼错时不应白屏，但要在控制台留痕
    console.warn(`[Icon] 未收录的图标名：${name}，已回退到 ${FALLBACK}`);
  }
  const key = (known ? name : FALLBACK) as IconName;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spin ? `animate-spin ${className ?? ''}` : className}
      aria-hidden={ariaLabel ? undefined : true}
      role={ariaLabel ? 'img' : undefined}
      data-icon={key}
    >
      {ariaLabel ? <title>{ariaLabel}</title> : null}
      <path d={PATHS[key]} />
    </svg>
  );
});

/** 已收录的图标名清单（组件面板与权限表单的图标选择器可用） */
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

/** 图标名 → path d 原始数据（大屏图标组件库 widgets/impl/icon/library.ts 的底座数据源） */
export const ICON_PATHS: Readonly<Record<string, string>> = PATHS;
