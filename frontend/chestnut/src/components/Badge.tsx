import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../utils/cn';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

const BADGE_TONE: Record<BadgeTone, string> = {
  neutral: 'bg-sunken text-ink-2',
  brand: 'bg-brand text-brand-fg',
  success: 'bg-success-solid text-on-solid',
  warning: 'bg-warning-solid text-on-solid',
  danger: 'bg-danger-solid text-on-solid',
  info: 'bg-info-solid text-on-solid',
};

export interface BadgeProps {
  /** 数值或自定义内容；0 且 hiddenWhenZero 时不渲染 */
  count?: ReactNode;
  tone?: BadgeTone;
  /** 封顶值，超出显示 `${max}+`，默认 99 */
  max?: number;
  /** 只显示小圆点（未读提示） */
  dot?: boolean;
  /** count 为 0 时完全隐藏 */
  hiddenWhenZero?: boolean;
  /** 像素级偏移微调 [x, y]，如 [2, -2] */
  offset?: [number | string, number | string];
  className?: string;
  children?: ReactNode;
}

/**
 * 计数与状态徽标（Badge）：
 * - 包裹模式（有 children）：角标自动绝对定位浮在目标元素右上角，自带 2px 背景遮挡切角白边；
 * - 独立模式（无 children）：行内展示（如 Tabs、列表项右侧计数）；
 * - 单数字保持 18×18 完美正圆，多数字保持标准胶囊型，文字居中不形变。
 */
export function Badge({
  count,
  tone = 'brand',
  max = 99,
  dot,
  hiddenWhenZero,
  offset,
  className,
  children,
}: BadgeProps) {
  const isAttached = Boolean(children);
  const isCountNumber = typeof count === 'number';
  const hidden =
    !dot &&
    (count === undefined ||
      count === null ||
      (hiddenWhenZero && count === 0));

  const offsetStyle: CSSProperties | undefined =
    offset && isAttached
      ? {
          transform: `translate(calc(50% + ${typeof offset[0] === 'number' ? `${offset[0]}px` : offset[0]}), calc(-50% + ${typeof offset[1] === 'number' ? `${offset[1]}px` : offset[1]}))`,
        }
      : undefined;

  let content: ReactNode = null;
  if (!dot) {
    if (isCountNumber) {
      content = count > max ? `${max}+` : count;
    } else {
      content = count;
    }
  }

  const isSingleDigit = isCountNumber && count >= 0 && count < 10;

  const badgeElement = hidden ? null : (
    <span
      style={offsetStyle}
      className={cn(
        'pointer-events-none select-none font-medium tabular transition-all',
        BADGE_TONE[tone],
        // 角标包裹模式：绝对定位在右上角
        isAttached && 'absolute top-0 right-0 z-10',
        dot
          ? cn(
              'rounded-full',
              isAttached
                ? 'size-2 -translate-y-1/2 translate-x-1/2 ring-2 ring-surface'
                : 'size-2 inline-block align-middle',
            )
          : cn(
              'inline-flex items-center justify-center rounded-full leading-none text-[11px]',
              // 单数字保持 18x18 正圆，多数字保持胶囊型
              'h-[18px] min-w-[18px]',
              isSingleDigit ? 'px-0' : 'px-1.5',
              isAttached && '-translate-y-1/2 translate-x-1/2 ring-2 ring-surface shadow-1',
            ),
        !isAttached && className,
      )}
    >
      {content}
    </span>
  );

  // 无 children 时纯独立渲染，无需外层 relative 容器
  if (!isAttached) {
    return badgeElement;
  }

  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      {children}
      {badgeElement}
    </span>
  );
}
