import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';

export interface SectionCardProps {
  title?: ReactNode;
  /** 标题下方的补充说明 */
  description?: ReactNode;
  /** 标题左侧图标名 */
  icon?: string;
  /** 右上角操作区（按钮、开关） */
  extra?: ReactNode;
  /** 去掉内边距，让表格/画布自己掌控（如嵌入 Table 时必须传 false） */
  padded?: boolean;
  /** 卡片底部区（分页、统计说明） */
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
}

/** 管理端内容分区容器：统一圆角、描边、标题层级（DOC-03 §8 圆角/间距规范） */
export function SectionCard({
  title,
  description,
  icon,
  extra,
  padded = true,
  footer,
  className,
  bodyClassName,
  children,
}: SectionCardProps) {
  const hasHeader = Boolean(title || extra);
  return (
    <section className={cn('flex min-h-0 flex-col rounded-lg border border-line bg-surface shadow-card', className)}>
      {hasHeader ? (
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              {icon ? <Icon name={icon} size={15} className="text-ink-brand" /> : null}
              <span className="truncate">{title}</span>
            </h3>
            {description ? <p className="mt-0.5 text-xs leading-relaxed text-ink-3">{description}</p> : null}
          </div>
          {extra ? <div className="flex shrink-0 items-center gap-2">{extra}</div> : null}
        </header>
      ) : null}
      <div className={cn('min-h-0 flex-1', padded && 'p-4', bodyClassName)}>{children}</div>
      {footer ? <footer className="shrink-0 border-t border-line px-4 py-2.5">{footer}</footer> : null}
    </section>
  );
}
