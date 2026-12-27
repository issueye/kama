import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  /** 图标名，默认 list */
  icon?: string;
  /** 主操作按钮（如「新建大屏」） */
  action?: ReactNode;
  className?: string;
}

/** 空状态：列表无数据 / 筛选无结果时使用（FR-WEB-03） */
export function EmptyState({ title, description, icon = 'list', action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-12 text-center', className)}>
      <span className="mb-1 inline-flex size-11 items-center justify-center rounded-full bg-canvas text-ink-3">
        <Icon name={icon} size={20} />
      </span>
      <p className="text-13 font-medium text-ink-2">{title}</p>
      {description ? <p className="max-w-[320px] text-xs leading-relaxed text-ink-3">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
