import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Select } from './Select';
import { useLocaleText } from '../locale';

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number, pageSize: number) => void;
  /** 每页条数候选项 */
  pageSizeOptions?: number[];
  /** 隐藏每页条数选择器（小表格用） */
  hideSizeChanger?: boolean;
  className?: string;
}

/** 页码序列：超过 7 页时以省略号折叠，始终保留首页、末页与当前页邻居 */
function pageSequence(page: number, totalPages: number): Array<number | '...'> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set<number>([1, totalPages, page, page - 1, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (page >= totalPages - 2) [totalPages - 3, totalPages - 2, totalPages - 1].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const result: Array<number | '...'> = [];
  let prev = 0;
  for (const value of sorted) {
    if (value - prev > 1) result.push('...');
    result.push(value);
    prev = value;
  }
  return result;
}

/** 分页器：与 PageResult（DOC-04 §1.1）一一对应，翻页即改 page / pageSize */
export function Pagination({
  page,
  pageSize,
  total,
  onChange,
  pageSizeOptions = [10, 20, 50, 100],
  hideSizeChanger,
  className,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const sequence = pageSequence(page, totalPages);
  const t = useLocaleText();
  const cell =
    'inline-flex h-7 min-w-[28px] items-center justify-center rounded border text-13 transition-colors';

  return (
    <div className={cn('flex flex-wrap items-center justify-end gap-3 text-13 text-ink-2', className)}>
      <span className="tabular text-xs text-ink-3">
        {t('pagination.total', { total: total })}
        {totalPages > 1 ? <span className="ml-1">· {t('pagination.pageInfo', { page, totalPages })}</span> : null}
      </span>

      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={t('pagination.prevPage')}
          disabled={page <= 1}
          onClick={() => onChange(page - 1, pageSize)}
          className={cn(cell, 'border-line bg-surface hover:border-brand/50 hover:text-ink-brand disabled:opacity-40 disabled:hover:border-line disabled:hover:text-ink-2')}
        >
          <Icon name="chevron-left" size={13} />
        </button>
        {sequence.map((item, index) =>
          item === '...' ? (
            <span key={`gap-${String(index)}`} className="px-0.5 text-ink-3">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              aria-current={item === page ? 'page' : undefined}
              onClick={() => onChange(item, pageSize)}
              className={cn(
                cell,
                'tabular',
                item === page
                  ? 'border-brand bg-brand text-brand-fg'
                  : 'border-line bg-surface hover:border-brand/50 hover:text-ink-brand',
              )}
            >
              {item}
            </button>
          ),
        )}
        <button
          type="button"
          aria-label={t('pagination.nextPage')}
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1, pageSize)}
          className={cn(cell, 'border-line bg-surface hover:border-brand/50 hover:text-ink-brand disabled:opacity-40 disabled:hover:border-line disabled:hover:text-ink-2')}
        >
          <Icon name="chevron-right" size={13} />
        </button>
      </div>

      {hideSizeChanger ? null : (
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-ink-3">{t('pagination.perPagePrefix')}</span>
          <Select
            size="sm"
            placeholder={null}
            className="w-[72px]"
            options={pageSizeOptions.map((size) => ({ value: size, label: String(size) }))}
            value={pageSize}
            onChange={(value) => onChange(1, Number(value))}
            aria-label={t('pagination.pageSizeLabel')}
          />
          <span className="text-xs text-ink-3">{t('pagination.perPageSuffix')}</span>
        </div>
      )}
    </div>
  );
}
