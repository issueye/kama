import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export type TagTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

const TONE: Record<TagTone, string> = {
  neutral: 'border-line bg-canvas text-ink-2',
  brand: 'border-brand/25 bg-brand-subtle text-ink-brand',
  success: 'border-success-border bg-success-bg text-success',
  warning: 'border-warning-border bg-warning-bg text-warning',
  danger: 'border-danger-border bg-danger-bg text-danger',
  info: 'border-info-border bg-info-bg text-info',
};

export interface TagProps {
  tone?: TagTone;
  /** 紧凑模式：表格单元格内使用 */
  size?: 'sm' | 'md';
  /** 圆点前缀，状态类标签常用 */
  dot?: boolean;
  className?: string;
  children?: ReactNode;
}

/** 状态标签（1=启用、published=已发布 之类的枚举可视化） */
export function Tag({ tone = 'neutral', size = 'md', dot, className, children }: TagProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded border font-medium',
        size === 'sm' ? 'px-1.5 py-px text-11' : 'px-2 py-0.5 text-xs',
        TONE[tone],
        className,
      )}
    >
      {dot ? <span className="size-1.5 rounded-full bg-current opacity-80" /> : null}
      {children}
    </span>
  );
}
