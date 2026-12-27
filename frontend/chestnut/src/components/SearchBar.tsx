import { useState, type FormEvent, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Button } from './Button';
import { Icon } from './Icon';
import { useLocaleText } from '../locale';

export interface SearchBarProps {
  /** 筛选项（Field 包裹的控件），横向自动排布 */
  children?: ReactNode;
  /** 点击查询或回车：拿到当前表单值（由调用方闭包持有的受控 state 即可） */
  onSearch: () => void;
  /** 重置：清空筛选项并触发一次查询 */
  onReset?: () => void;
  /** 右侧附加操作（新建按钮等） */
  extra?: ReactNode;
  /** 折叠超出视口的筛选项 */
  collapsible?: boolean;
  loading?: boolean;
  /** 是否保留外层独立卡片边框与内边距，默认为 false（去除外部框），设为 true 可恢复独立卡片风格 */
  bordered?: boolean;
  className?: string;
}

/**
 * 列表页筛选条：一行内联排布 + 查询/重置，回车即查询（FR-WEB-03 的统一体验）。
 * 默认去除外部框，融入 PageContainer 页面主体卡片中；支持受控查询与重置。
 */
export function SearchBar({
  children,
  onSearch,
  onReset,
  extra,
  collapsible,
  loading,
  bordered = false,
  className,
}: SearchBarProps) {
  const t = useLocaleText();
  const [expanded, setExpanded] = useState(!collapsible);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    onSearch();
  };

  return (
    <form
      onSubmit={submit}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2.5',
        bordered && 'rounded-lg border border-line bg-surface px-4 py-3',
        className,
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2.5',
          collapsible && !expanded && 'overflow-hidden max-h-8',
        )}
      >
        {children}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {collapsible ? (
          <Button
            variant="ghost"
            size="sm"
            iconEnd={expanded ? 'chevron-up' : 'chevron-down'}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? t('searchBar.collapse') : t('searchBar.expand')}
          </Button>
        ) : null}
        <Button type="submit" variant="primary" size="sm" icon="search" loading={loading}>
          {t('common.search')}
        </Button>
        {onReset ? (
          <Button type="button" size="sm" icon="refresh" onClick={onReset}>
            {t('common.reset')}
          </Button>
        ) : null}
        {extra}
      </div>
    </form>
  );
}

/** 筛选项标签：与 Field 的区别是它不带错误态，用于行内紧凑筛选 */
export function SearchField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex shrink-0 items-center gap-1.5 whitespace-nowrap', className)}>
      <span className="flex shrink-0 items-center gap-1 text-xs text-ink-3 whitespace-nowrap">
        <Icon name="filter" size={12} className="shrink-0" />
        <span>{label}</span>
      </span>
      {children}
    </label>
  );
}
