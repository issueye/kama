/**
 * 独立数字滚动组件（M34）：countup.js 的组件化封装。
 * - value 为有限数字（含数字型字符串）→ 初始从 0 滚入，变化时从当前显示值平滑续滚；
 * - value 为非数字文本 → 原样展示，不做动画；
 * - 格式化（小数位/千分位/前后缀）由 countup.js 承担，元素文本完全由库接管（children 留空）。
 */
import type { CSSProperties } from 'react';
import type { CountUpOptions } from 'countup.js';
import { useCountUp } from '../hooks/useCountUp';

export interface CountNumberProps {
  /** 目标值：有限数字（含数字型字符串）滚动，其他文本原样展示 */
  value: number | string;
  /** 小数位（默认 0） */
  decimalPlaces?: number;
  /** 千分位分隔符（传空串禁用分组，默认 ','） */
  separator?: string;
  /** 小数点符号（默认 '.'） */
  decimal?: string;
  /** 数值前缀（渲染在数字文本内） */
  prefix?: string;
  /** 数值后缀（渲染在数字文本内） */
  suffix?: string;
  /** 动画时长秒（默认 0.8） */
  duration?: number;
  /** 透传 countup.js 其余配置（优先级最高） */
  options?: CountUpOptions;
  className?: string;
  style?: CSSProperties;
  title?: string;
}

/** 数字型字符串转 number（保留千分位格式化能力），其余原样返回 */
export function resolveCountValue(value: number | string): number | string {
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (value.trim() === '') return value;
  const num = Number(value);
  return Number.isFinite(num) ? num : value;
}

export function CountNumber({
  value,
  decimalPlaces = 0,
  separator = ',',
  decimal,
  prefix,
  suffix,
  duration = 0.8,
  options,
  className,
  style,
  title,
}: CountNumberProps) {
  const ref = useCountUp<HTMLSpanElement>(resolveCountValue(value), {
    decimalPlaces,
    separator,
    ...(decimal !== undefined ? { decimal } : {}),
    ...(prefix ? { prefix } : {}),
    ...(suffix ? { suffix } : {}),
    duration,
    ...options,
  });
  return <span ref={ref} className={className} style={style} title={title} />;
}
