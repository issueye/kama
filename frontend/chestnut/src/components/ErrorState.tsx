import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Button } from './Button';
import { useLocaleText } from '../locale';

export interface ErrorStateProps {
  /** 一句话标题，默认「加载失败」 */
  title?: ReactNode;
  /** 具体原因：直接展示 ApiError.message */
  description?: ReactNode;
  /** 链路追踪号，展示出来便于报障（DOC-04 §1 traceId） */
  traceId?: string;
  onRetry?: () => void;
  retryText?: string;
  /** 紧凑模式：嵌在组件卡片里（大屏组件降级）时使用 */
  compact?: boolean;
  className?: string;
}

/** 错误态 + 重试：取数失败、详情加载失败都用它，禁止只留一句「出错了」 */
export function ErrorState({
  title,
  description,
  traceId,
  onRetry,
  retryText,
  compact,
  className,
}: ErrorStateProps) {
  const t = useLocaleText();
  const heading = title ?? t('errorState.title');
  const retry = retryText ?? t('errorState.retry');
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2 text-center',
        compact ? 'px-3 py-4' : 'px-6 py-12',
        className,
      )}
    >
      <span
        className={cn(
          'inline-flex items-center justify-center rounded-full bg-danger-bg text-danger',
          compact ? 'size-8' : 'size-11',
        )}
      >
        <Icon name={compact ? 'warning' : 'error'} size={compact ? 16 : 20} />
      </span>
      <p className={cn('font-medium text-ink-2', compact ? 'text-xs' : 'text-13')}>{heading}</p>
      {description ? (
        <p className="max-w-[360px] text-xs leading-relaxed break-words text-ink-3">{description}</p>
      ) : null}
      {traceId ? <p className="text-11 text-ink-3/80">{t('errorState.traceId', { id: traceId })}</p> : null}
      {onRetry ? (
        <Button size={compact ? 'sm' : 'md'} variant="outline" icon="refresh" className="mt-1" onClick={onRetry}>
          {retry}
        </Button>
      ) : null}
    </div>
  );
}
