import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { useLocaleText } from '../locale';

export interface PageHeaderProps {
  title: ReactNode;
  /** 一句话说明本页能干什么（首次使用的用户需要它） */
  description?: ReactNode;
  icon?: string;
  /** 右侧主操作区：新建、刷新、视图切换 */
  actions?: ReactNode;
  /** 标题左侧返回按钮 */
  onBack?: () => void;
  className?: string;
}

/** 页面级标题条：所有管理页顶部统一使用，保证标题与操作区位置一致（FR-WEB-01） */
export function PageHeader({ title, description, icon, actions, onBack, className }: PageHeaderProps) {
  const t = useLocaleText();
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-3', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {onBack ? (
          <button
            type="button"
            aria-label={t('pageHeader.back')}
            onClick={onBack}
            className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded border border-line bg-surface text-ink-2 transition-colors hover:border-brand/50 hover:text-ink-brand"
          >
            <Icon name="arrow-left" size={15} />
          </button>
        ) : null}
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 truncate text-lg font-semibold text-ink">
            {icon ? <Icon name={icon} size={18} className="shrink-0 text-ink-brand" /> : null}
            {title}
          </h1>
          {description ? <p className="mt-1 text-xs leading-relaxed text-ink-3">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
