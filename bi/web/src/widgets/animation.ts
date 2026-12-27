/**
 * 组件统一动效（M32）：基于 anime.js v4 的入场动画。
 * 配置模型见 types/widget.ts 的 WidgetAnimationConfig，存于 widget.option.entrance
 * （ConfigPanel「动效」段统一编辑；WidgetRenderer 在组件挂载或收到重播令牌时触发一次）。
 * 注意：不要回读 option.animation——那是 border/decoration 的旧私有装饰动效键。
 */
import { animate } from 'animejs';
import type { WidgetAnimationConfig, WidgetAnimationEase, WidgetAnimationType } from '@/types/widget';

export const ANIMATION_TYPE_OPTIONS: Array<{ value: WidgetAnimationType; label: string }> = [
  { value: 'none', label: '无 (None)' },
  { value: 'fade', label: '淡入 (Fade)' },
  { value: 'slideLeft', label: '左侧滑入 (Slide Left)' },
  { value: 'slideRight', label: '右侧滑入 (Slide Right)' },
  { value: 'slideUp', label: '下方滑入 (Slide Up)' },
  { value: 'slideDown', label: '上方滑入 (Slide Down)' },
  { value: 'zoom', label: '缩放进入 (Zoom)' },
  { value: 'rotate', label: '旋转进入 (Rotate)' },
  { value: 'bounce', label: '弹跳落下 (Bounce)' },
];

export const ANIMATION_EASE_OPTIONS: Array<{ value: WidgetAnimationEase; label: string }> = [
  { value: 'linear', label: '匀速 (Linear)' },
  { value: 'inQuad', label: '加速 (In Quad)' },
  { value: 'outQuad', label: '减速 (Out Quad)' },
  { value: 'inOutQuad', label: '先加速后减速 (In-Out Quad)' },
  { value: 'outCubic', label: '快出缓收 (Out Cubic)' },
  { value: 'outElastic', label: '弹性过冲 (Out Elastic)' },
  { value: 'outBounce', label: '回弹 (Out Bounce)' },
];

export const DEFAULT_ANIMATION: WidgetAnimationConfig = {
  enabled: true,
  type: 'fade',
  duration: 800,
  delay: 0,
  easing: 'outQuad',
  distance: 60,
};

const clampRange = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

/** 归一化 option.animation：非法/缺省字段回落默认值（存量组件零配置即获得淡入动效） */
export function normalizeAnimation(raw: unknown): WidgetAnimationConfig {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<WidgetAnimationConfig>;
  const type = ANIMATION_TYPE_OPTIONS.some((t) => t.value === o.type)
    ? (o.type as WidgetAnimationType)
    : DEFAULT_ANIMATION.type;
  const easing = ANIMATION_EASE_OPTIONS.some((e) => e.value === o.easing)
    ? (o.easing as WidgetAnimationEase)
    : DEFAULT_ANIMATION.easing;
  return {
    enabled: o.enabled !== false,
    type,
    easing,
    duration: clampRange(o.duration, 0, 5000, DEFAULT_ANIMATION.duration),
    delay: clampRange(o.delay, 0, 5000, DEFAULT_ANIMATION.delay),
    distance: clampRange(o.distance, 10, 500, DEFAULT_ANIMATION.distance),
    replayToken: typeof o.replayToken === 'number' ? o.replayToken : 0,
  };
}

/** slide/bounce 类动效（配置面板据此显示位移距离输入） */
export function isDistanceAnimation(type: WidgetAnimationType): boolean {
  return type === 'slideLeft' || type === 'slideRight' || type === 'slideUp' || type === 'slideDown' || type === 'bounce';
}

/** 纯函数：动效配置 → anime.js v4 参数（from→to 数组形态）；关闭或 none 返回 null */
export function buildEntranceParams(config: WidgetAnimationConfig): Record<string, unknown> | null {
  if (!config.enabled || config.type === 'none') return null;
  const d = config.distance;
  const base = { duration: config.duration, delay: config.delay, ease: config.easing };
  switch (config.type) {
    case 'fade':
      return { ...base, opacity: [0, 1] };
    case 'slideLeft':
      return { ...base, opacity: [0, 1], translateX: [-d, 0] };
    case 'slideRight':
      return { ...base, opacity: [0, 1], translateX: [d, 0] };
    case 'slideUp':
      return { ...base, opacity: [0, 1], translateY: [d, 0] };
    case 'slideDown':
      return { ...base, opacity: [0, 1], translateY: [-d, 0] };
    case 'zoom':
      return { ...base, opacity: [0, 1], scale: [0.5, 1] };
    case 'rotate':
      return { ...base, opacity: [0, 1], rotate: [-180, 0] };
    case 'bounce':
      // 弹跳落下强制 outBounce 缓动才有"落地弹"手感
      return { ...base, opacity: [0, 1], translateY: [-d, 0], ease: 'outBounce' };
  }
}

/** 播放入场动画：先同步置透明避免首帧闪现终态，再交给 anime.js 播放 */
export function playEntrance(el: HTMLElement, config: WidgetAnimationConfig): void {
  const params = buildEntranceParams(config);
  if (!params) {
    el.style.opacity = '';
    return;
  }
  el.style.opacity = '0';
  animate(el, params as Parameters<typeof animate>[1]);
}
