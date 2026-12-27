import { forwardRef, useState, Fragment, type CSSProperties, type ReactNode, type Ref } from 'react';
import { cn } from '../utils/cn';
import { useTheme } from '../theme';
import { Checkbox } from './Checkbox';
import { EmptyState } from './EmptyState';
import { Icon } from './Icon';
import { Skeleton } from './Skeleton';
import { useLocaleText } from '../locale';

export type TableSortOrder = 'asc' | 'desc' | null;

export type TableSize = 'sm' | 'md' | 'lg';

export type ColumnEllipsis = boolean | { tooltip?: boolean | ReactNode };

export type ColumnWrap = boolean | 'break-all' | 'break-words' | 'nowrap';

export interface TableColumn<T> {
  /** 列唯一 key，同时作为 React key */
  key: string;
  title: ReactNode;
  /** 直接取值的字段名（与 render 二选一，render 优先） */
  dataIndex?: keyof T;
  /** 单元格渲染：操作列、状态标签都在这里 */
  render?: (row: T, index: number) => ReactNode;
  align?: 'left' | 'center' | 'right';
  /** 列宽：数字按 px，字符串原样（如 '12%'） */
  width?: number | string;
  /** 内容过长时省略号截断；为 true 或配置项时悬停自动弹出 Chestnut Tooltip 气泡展示完整内容 */
  ellipsis?: ColumnEllipsis;
  /** 文本换行策略：'break-all' 任意字符截断，'break-words' 单词折行，'nowrap' 强制单行 */
  wrap?: ColumnWrap;
  /** 表头提示文案（如「口令恒为掩码」） */
  tip?: string;
  /** 隐藏该列但仍占位（响应式裁剪用） */
  hidden?: boolean;
  /** 排序配置：传 true 代表服务端排序，传排序函数代表本地排序 */
  sorter?: boolean | ((a: T, b: T) => number);
  /** 受控排序方向 */
  sortOrder?: TableSortOrder;
  /** 默认排序方向 */
  defaultSortOrder?: 'asc' | 'desc';
  /** 固定列：固定在最左或最右侧（配合 scroll.x 横向滚动） */
  fixed?: 'left' | 'right';
}

export interface TableRowSelection<T> {
  /** 选择模式：默认 'checkbox' 多选，支持 'radio' 单选 */
  type?: 'checkbox' | 'radio';
  /** 受控选中的 rowKey 数组 */
  selectedRowKeys: (string | number)[];
  /** 选中变更回调 */
  onChange: (selectedRowKeys: (string | number)[], selectedRows: T[]) => void;
  /** 自定义行复选框属性（如禁用某些行勾选） */
  getCheckboxProps?: (row: T) => { disabled?: boolean };
  /** 固定在最左侧，默认 true */
  fixed?: boolean;
}

export interface TableExpandable<T> {
  /** 展开区域内容渲染 */
  expandedRowRender: (row: T, index: number) => ReactNode;
  /** 是否允许展开该行，默认均可展开 */
  rowExpandable?: (row: T) => boolean;
  /** 受控展开行的 key 数组 */
  expandedRowKeys?: (string | number)[];
  /** 默认展开的行 key 数组 */
  defaultExpandedRowKeys?: (string | number)[];
  /** 展开行发生变化时的回调 */
  onExpandedRowsChange?: (keys: (string | number)[]) => void;
  /** 展开图标列是否固定在最左侧 */
  fixed?: boolean;
}

export interface TableScroll {
  /** 横向最小宽度（超出横向滚动） */
  x?: number | string;
  /** 纵向最大高度（超出表体滚动，表头自动吸顶） */
  y?: number | string;
}

export interface TableProps<T> {
  columns: TableColumn<T>[];
  dataSource: T[];
  /** 行主键；后端实体统一用 id，前端临时对象用字符串 key */
  rowKey: (row: T, index: number) => string | number;
  loading?: boolean;
  /** 骨架行数，默认 5 */
  loadingRows?: number;
  /** 空状态文案 */
  emptyText?: ReactNode;
  emptyDescription?: ReactNode;
  /** 自定义空状态整体渲染（如带「新建」按钮） */
  empty?: ReactNode;
  /** 行点击（选中一行如数据集列表）；传了会显示 pointer 光标 */
  onRowClick?: (row: T, index: number) => void;
  /** 行级类名/样式（设计器图层面板高亮当前行用） */
  rowClassName?: (row: T, index: number) => string;
  selectedRowKey?: string | number;
  /** 斑马纹 */
  striped?: boolean;
  /** 是否带边框卡片外壳 */
  bordered?: boolean;
  /** 顶部工具区（搜索条、批量按钮），与表格同属一个卡片 */
  toolbar?: ReactNode;
  /** 底部区（通常放 Pagination） */
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;

  // === 增强特性 ===
  /** 尺寸档位：'sm' 紧凑高密，'md' 默认标准，'lg' 宽敞大屏 */
  size?: TableSize;
  /** 行选择配置（复选框/单选框、全选） */
  rowSelection?: TableRowSelection<T>;
  /** 展开行配置（子详情、折叠面板） */
  expandable?: TableExpandable<T>;
  /** 滚动配置（横向/纵向） */
  scroll?: TableScroll;
  /** 排序改变回调（服务端排序通知） */
  onSortChange?: (key: string, order: TableSortOrder) => void;
  /** 表格布局算法：'auto' 自适应内容，'fixed' 严格按照列宽约束（当有列指定 ellipsis 时自动生效） */
  tableLayout?: 'auto' | 'fixed';
}

const ALIGN: Record<NonNullable<TableColumn<unknown>['align']>, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
};

const SIZE_CONFIG: Record<TableSize, { th: string; td: string; text: string }> = {
  sm: {
    th: 'px-2.5 py-1.5 text-xs font-semibold',
    td: 'px-2.5 py-1.5 text-xs',
    text: 'text-xs',
  },
  md: {
    th: 'px-3 py-2.5 text-xs font-semibold',
    td: 'px-3 py-2.5 text-13',
    text: 'text-13',
  },
  lg: {
    th: 'px-4 py-3.5 text-13 font-semibold',
    td: 'px-4 py-3.5 text-14',
    text: 'text-14',
  },
};

function toWidth(width?: number | string): string | undefined {
  if (width === undefined) return undefined;
  return typeof width === 'number' ? `${width}px` : width;
}

/** 递归提取 React 节点中的纯文本，用于无副作用的原生 HTML title 提示 */
function extractTitleText(node: ReactNode): string | undefined {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    const text = node.map(extractTitleText).filter(Boolean).join('');
    return text || undefined;
  }
  if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    if (props && 'children' in props) {
      return extractTitleText(props.children);
    }
  }
  return undefined;
}

/**
 * 企业级数据表格（泛型、零第三方依赖）。
 * - 尺寸支持：sm（紧凑）、md（标准）、lg（宽敞）；
 * - 批量选择：rowSelection 支持全选、半选 Checkbox 与单选 Radio；
 * - 列排序：表头排序箭头，支持受控服务端模式与前端本地排序；
 * - 展开行：expandable 支持任意复杂子面板就近展开嵌套；
 * - 冻结列与滚动：fixed left/right 与 scroll x/y 表头吸顶；
 * - 骨架屏加载与空态自定义。
 */
function TableInner<T>(
  {
    columns,
    dataSource,
    rowKey,
    loading,
    loadingRows = 5,
    emptyText,
    emptyDescription,
    empty,
    onRowClick,
    rowClassName,
    selectedRowKey,
    striped,
    bordered = true,
    toolbar,
    footer,
    className,
    bodyClassName,
    size,
    rowSelection,
    expandable,
    scroll,
    onSortChange,
    tableLayout,
  }: TableProps<T>,
  ref: Ref<HTMLDivElement>,
) {
  const t = useLocaleText();
  const theme = useTheme();
  const resolvedSize = size ?? theme.size ?? 'md';
  // 1. 过滤可见列
  const visibleColumns = columns.filter((col) => !col.hidden);

  // 1.1 表格布局算法：若显式配置 tableLayout 或有列开启 ellipsis 时自动启用 fixed 布局
  const hasEllipsisColumn = visibleColumns.some((col) => Boolean(col.ellipsis));
  const isTableFixed = tableLayout ? tableLayout === 'fixed' : hasEllipsisColumn;

  // 2. 内部排序状态（当列未提供受控 sortOrder 时生效）
  const [internalSort, setInternalSort] = useState<{ key: string; order: TableSortOrder }>(() => {
    const defaultCol = visibleColumns.find((c) => c.defaultSortOrder);
    if (defaultCol) {
      return { key: defaultCol.key, order: defaultCol.defaultSortOrder ?? null };
    }
    return { key: '', order: null };
  });

  // 获取有效排序状态：受控优先
  const controlledCol = visibleColumns.find((c) => c.sortOrder !== undefined);
  const activeSortKey = controlledCol ? controlledCol.key : internalSort.key;
  const activeSortOrder: TableSortOrder = controlledCol
    ? (controlledCol.sortOrder ?? null)
    : internalSort.order;

  // 排序触发
  const handleHeaderSort = (column: TableColumn<T>) => {
    if (!column.sorter) return;
    const isCurrent = activeSortKey === column.key;
    let nextOrder: TableSortOrder = 'asc';
    if (isCurrent) {
      if (activeSortOrder === 'asc') nextOrder = 'desc';
      else if (activeSortOrder === 'desc') nextOrder = null;
      else nextOrder = 'asc';
    }

    if (!controlledCol) {
      setInternalSort({ key: nextOrder ? column.key : '', order: nextOrder });
    }
    onSortChange?.(column.key, nextOrder);
  };

  // 数据就地排序（当提供函数型 sorter 且排序生效时）
  let processedData = dataSource;
  if (activeSortKey && activeSortOrder) {
    const targetCol = visibleColumns.find((c) => c.key === activeSortKey);
    if (targetCol && typeof targetCol.sorter === 'function') {
      const compareFn = targetCol.sorter;
      processedData = [...dataSource].sort((a, b) => {
        const res = compareFn(a, b);
        return activeSortOrder === 'desc' ? -res : res;
      });
    }
  }

  // 3. 内部展开状态（支持受控与非受控）
  const [internalExpandedKeys, setInternalExpandedKeys] = useState<(string | number)[]>(
    expandable?.defaultExpandedRowKeys ?? [],
  );
  const activeExpandedKeys = expandable?.expandedRowKeys ?? internalExpandedKeys;

  const toggleExpand = (key: string | number) => {
    const isExpanded = activeExpandedKeys.includes(key);
    const next = isExpanded
      ? activeExpandedKeys.filter((k) => k !== key)
      : [...activeExpandedKeys, key];
    if (expandable?.expandedRowKeys === undefined) {
      setInternalExpandedKeys(next);
    }
    expandable?.onExpandedRowsChange?.(next);
  };

  // 4. 选择行逻辑
  const selectionType = rowSelection?.type ?? 'checkbox';
  const selectedKeys = rowSelection?.selectedRowKeys ?? [];

  // 获取所有未禁用的行 key
  const selectableRows = processedData
    .map((row, index) => ({
      key: rowKey(row, index),
      row,
      disabled: rowSelection?.getCheckboxProps?.(row)?.disabled ?? false,
    }))
    .filter((item) => !item.disabled);

  const selectedCountInSelectable = selectableRows.filter((item) =>
    selectedKeys.includes(item.key),
  ).length;

  const allChecked = selectableRows.length > 0 && selectedCountInSelectable === selectableRows.length;
  const indeterminate =
    selectedCountInSelectable > 0 && selectedCountInSelectable < selectableRows.length;

  const handleSelectAll = (nextChecked: boolean) => {
    if (!rowSelection) return;
    const selectableKeys = selectableRows.map((item) => item.key);
    let nextKeys: (string | number)[];
    if (nextChecked) {
      nextKeys = Array.from(new Set([...selectedKeys, ...selectableKeys]));
    } else {
      nextKeys = selectedKeys.filter((key) => !selectableKeys.includes(key));
    }
    const nextRows = processedData.filter((r, i) => nextKeys.includes(rowKey(r, i)));
    rowSelection.onChange(nextKeys, nextRows);
  };

  const handleSelectRow = (key: string | number, row: T) => {
    if (!rowSelection) return;
    if (selectionType === 'radio') {
      rowSelection.onChange([key], [row]);
      return;
    }
    const nextKeys = selectedKeys.includes(key)
      ? selectedKeys.filter((k) => k !== key)
      : [...selectedKeys, key];
    const nextRows = processedData.filter((r, i) => nextKeys.includes(rowKey(r, i)));
    rowSelection.onChange(nextKeys, nextRows);
  };

  // 尺寸样式
  const sizeConfig = SIZE_CONFIG[resolvedSize];

  // 统计总列数（包含可选展开列、复选框列）
  let totalColumns = visibleColumns.length;
  if (expandable) totalColumns += 1;
  if (rowSelection) totalColumns += 1;

  // 固定列表格吸附样式
  const getFixedThStyle = (fixed?: 'left' | 'right'): CSSProperties | undefined => {
    if (fixed === 'left') return { position: 'sticky', left: 0, zIndex: 12 };
    if (fixed === 'right') return { position: 'sticky', right: 0, zIndex: 12 };
    return undefined;
  };

  const getFixedTdStyle = (fixed?: 'left' | 'right'): CSSProperties | undefined => {
    if (fixed === 'left') return { position: 'sticky', left: 0, zIndex: 9 };
    if (fixed === 'right') return { position: 'sticky', right: 0, zIndex: 9 };
    return undefined;
  };

  return (
    <div
      ref={ref}
      className={cn(
        'flex min-h-0 w-full flex-col overflow-hidden',
        bordered && 'rounded-lg border border-line bg-surface shadow-1',
        className,
      )}
    >
      {toolbar ? (
        <div className="shrink-0 border-b border-line bg-surface px-4 py-3">{toolbar}</div>
      ) : null}

      <div
        className={cn('min-h-0 flex-1 overflow-auto', bodyClassName)}
        style={
          scroll?.y
            ? { maxHeight: typeof scroll.y === 'number' ? `${scroll.y}px` : scroll.y }
            : undefined
        }
      >
        <table
          className={cn('w-full border-separate border-spacing-0', isTableFixed && 'table-fixed', sizeConfig.text)}
          style={
            scroll?.x
              ? { minWidth: typeof scroll.x === 'number' ? `${scroll.x}px` : scroll.x }
              : undefined
          }
        >
          <thead className="sticky top-0 z-10 bg-canvas">
            <tr className="bg-canvas">
              {/* 展开图标表头列 */}
              {expandable ? (
                <th
                  style={getFixedThStyle(expandable.fixed ? 'left' : undefined)}
                  className={cn(
                    'w-10 min-w-[40px] border-b border-line px-2 text-center bg-canvas',
                    expandable.fixed && 'shadow-[1px_0_0_0_rgb(var(--border-default))]',
                  )}
                />
              ) : null}

              {/* 多选 / 单选表头列 */}
              {rowSelection ? (
                <th
                  style={getFixedThStyle(rowSelection.fixed !== false ? 'left' : undefined)}
                  className={cn(
                    'w-11 min-w-[44px] border-b border-line px-3 text-center bg-canvas',
                    rowSelection.fixed !== false && 'shadow-[1px_0_0_0_rgb(var(--border-default))]',
                  )}
                >
                  {selectionType === 'checkbox' ? (
                    <div className="flex items-center justify-center">
                      <Checkbox
                        checked={allChecked}
                        indeterminate={indeterminate}
                        disabled={selectableRows.length === 0}
                        onChange={handleSelectAll}
                      />
                    </div>
                  ) : null}
                </th>
              ) : null}

              {/* 数据列表头 */}
              {visibleColumns.map((column) => {
                const canSort = Boolean(column.sorter);
                const isSortActive = activeSortKey === column.key;
                const isAsc = isSortActive && activeSortOrder === 'asc';
                const isDesc = isSortActive && activeSortOrder === 'desc';

                return (
                  <th
                    key={column.key}
                    style={{
                      width: toWidth(column.width),
                      ...getFixedThStyle(column.fixed),
                    }}
                    onClick={canSort ? () => handleHeaderSort(column) : undefined}
                    className={cn(
                      'border-b border-line text-ink-2 whitespace-nowrap select-none bg-canvas transition-colors',
                      sizeConfig.th,
                      ALIGN[column.align ?? 'left'],
                      canSort && 'cursor-pointer hover:bg-hover hover:text-ink',
                      column.fixed === 'left' && 'shadow-[1px_0_0_0_rgb(var(--border-default))]',
                      column.fixed === 'right' && 'shadow-[-1px_0_0_0_rgb(var(--border-default))]',
                    )}
                  >
                    <div
                      className={cn(
                        'inline-flex items-center gap-1.5',
                        column.align === 'right' && 'justify-end',
                        column.align === 'center' && 'justify-center',
                      )}
                    >
                      <span>{column.title}</span>

                      {/* 提示图标 */}
                      {column.tip ? (
                        <span title={column.tip} className="inline-flex cursor-help text-ink-3">
                          <Icon name="info" size={13} />
                        </span>
                      ) : null}

                      {/* 排序双向箭头 */}
                      {canSort ? (
                        <span className="ml-0.5 inline-flex flex-col items-center justify-center -space-y-1 text-ink-dis transition-colors">
                          <Icon
                            name="chevron-up"
                            size={11}
                            strokeWidth={isAsc ? 3 : 2}
                            className={cn(
                              'transition-colors',
                              isAsc ? 'text-ink-brand' : 'opacity-40 hover:opacity-100',
                            )}
                          />
                          <Icon
                            name="chevron-down"
                            size={11}
                            strokeWidth={isDesc ? 3 : 2}
                            className={cn(
                              'transition-colors',
                              isDesc ? 'text-ink-brand' : 'opacity-40 hover:opacity-100',
                            )}
                          />
                        </span>
                      ) : null}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {loading && processedData.length === 0
              ? Array.from({ length: loadingRows }).map((_, rowIndex) => {
                  const isLastSkeleton = rowIndex === loadingRows - 1;
                  const borderCls = isLastSkeleton ? 'border-b-0' : 'border-b border-line/70';
                  return (
                    <tr key={`skeleton-${String(rowIndex)}`}>
                      {expandable ? (
                        <td className={cn(borderCls, 'px-2 text-center', sizeConfig.td)}>
                          <Skeleton width="16px" height={16} />
                        </td>
                      ) : null}
                      {rowSelection ? (
                        <td className={cn(borderCls, 'px-3 text-center', sizeConfig.td)}>
                          <Skeleton width="16px" height={16} />
                        </td>
                      ) : null}
                      {visibleColumns.map((column) => (
                        <td key={column.key} className={cn(borderCls, sizeConfig.td)}>
                          <Skeleton width="70%" />
                        </td>
                      ))}
                    </tr>
                  );
                })
              : processedData.map((row, rowIndex) => {
                  const key = rowKey(row, rowIndex);
                  const isRowSelectedByKey =
                    selectedRowKey !== undefined && selectedRowKey === key;
                  const isChecked = selectedKeys.includes(key);
                  const isRowHighlighted = isRowSelectedByKey || isChecked;
                  const isExpanded = activeExpandedKeys.includes(key);
                  const canExpand = expandable?.rowExpandable ? expandable.rowExpandable(row) : true;
                  const checkboxProps = rowSelection?.getCheckboxProps?.(row) ?? {};
                  const isLastRow = rowIndex === processedData.length - 1;
                  const rowBorderCls =
                    isLastRow && (!expandable || !isExpanded) ? 'border-b-0' : 'border-b border-line/70';

                  return (
                    <Fragment key={key}>
                      <tr className="group/row">
                        {/* 展开按钮单元格 */}
                        {expandable ? (
                          <td
                            style={getFixedTdStyle(expandable.fixed ? 'left' : undefined)}
                            className={cn(
                              rowBorderCls,
                              'px-2 text-center transition-colors',
                              isRowHighlighted
                                ? 'bg-brand-subtle'
                                : 'bg-surface group-hover/row:bg-brand-subtle/40',
                              expandable.fixed && 'shadow-[1px_0_0_0_rgb(var(--border-default))]',
                            )}
                          >
                            {canExpand ? (
                              <button
                                type="button"
                                aria-label={isExpanded ? t('table.collapseDetail') : t('table.expandDetail')}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleExpand(key);
                                }}
                                className="inline-flex size-6 items-center justify-center rounded text-ink-3 transition-all hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30"
                              >
                                <Icon
                                  name="chevron-right"
                                  size={13}
                                  strokeWidth={2.4}
                                  className={cn('transition-transform duration-200', isExpanded && 'rotate-90')}
                                />
                              </button>
                            ) : null}
                          </td>
                        ) : null}

                        {/* 复选框 / 单选框单元格 */}
                        {rowSelection ? (
                          <td
                            style={getFixedTdStyle(rowSelection.fixed !== false ? 'left' : undefined)}
                            onClick={(e) => e.stopPropagation()}
                            className={cn(
                              rowBorderCls,
                              'px-3 text-center transition-colors',
                              isRowHighlighted
                                ? 'bg-brand-subtle'
                                : 'bg-surface group-hover/row:bg-brand-subtle/40',
                              rowSelection.fixed !== false &&
                                'shadow-[1px_0_0_0_rgb(var(--border-default))]',
                            )}
                          >
                            <div className="flex items-center justify-center">
                              {selectionType === 'radio' ? (
                                <button
                                type="button"
                                role="radio"
                                aria-checked={isChecked}
                                disabled={checkboxProps.disabled}
                                onClick={() => handleSelectRow(key, row)}
                                className={cn(
                                  'flex size-[16px] shrink-0 items-center justify-center rounded-full border transition-colors',
                                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
                                  checkboxProps.disabled && 'cursor-not-allowed opacity-50',
                                  isChecked
                                    ? 'border-brand'
                                    : 'border-line bg-surface hover:border-brand/60',
                                )}
                              >
                                {isChecked ? <span className="size-2 rounded-full bg-brand" /> : null}
                              </button>
                            ) : (
                              <Checkbox
                                checked={isChecked}
                                disabled={checkboxProps.disabled}
                                onChange={() => handleSelectRow(key, row)}
                              />
                            )}
                          </div>
                        </td>
                      ) : null}

                      {/* 数据列单元格 */}
                      {visibleColumns.map((column) => {
                        const content = column.render
                          ? column.render(row, rowIndex)
                          : column.dataIndex
                            ? (String(row[column.dataIndex] ?? '') || '-')
                            : '-';

                        const isEllipsis = Boolean(column.ellipsis);
                        const wrapStrategy = column.wrap;

                        // 格式化换行或溢出截断样式
                        const wrapClass = isEllipsis
                          ? 'truncate block'
                          : wrapStrategy === 'break-all'
                            ? 'break-all whitespace-normal'
                            : wrapStrategy === 'nowrap'
                              ? 'whitespace-nowrap'
                              : wrapStrategy === true || wrapStrategy === 'break-words'
                                ? 'break-words whitespace-normal'
                                : undefined;

                        // 提示文本提取：采用浏览器原生 title 属性呈现完整文本，避免绝对定位浮层在具有 overflow: hidden 的 td 容器内被裁剪形成黑块或边缘遮挡
                        let titleText: string | undefined = undefined;
                        if (isEllipsis && content !== '-') {
                          if (
                            typeof column.ellipsis === 'object' &&
                            column.ellipsis.tooltip !== undefined
                          ) {
                            if (typeof column.ellipsis.tooltip === 'string') {
                              titleText = column.ellipsis.tooltip;
                            } else if (column.ellipsis.tooltip === true) {
                              titleText = extractTitleText(content);
                            }
                          } else if (column.ellipsis === true) {
                            titleText = extractTitleText(content);
                          }
                        }

                        const cellInner = isEllipsis ? (
                          <span className="block truncate" title={titleText}>
                            {content}
                          </span>
                        ) : wrapClass ? (
                          <span className={wrapClass}>{content}</span>
                        ) : (
                          content
                        );

                        return (
                          <td
                            key={column.key}
                            style={{
                              width: toWidth(column.width),
                              ...getFixedTdStyle(column.fixed),
                            }}
                            onClick={onRowClick ? () => onRowClick(row, rowIndex) : undefined}
                            className={cn(
                              rowBorderCls,
                              'align-middle text-ink transition-colors',
                              sizeConfig.td,
                              ALIGN[column.align ?? 'left'],
                              isEllipsis && 'max-w-0 overflow-hidden',
                              onRowClick && 'cursor-pointer',
                              striped && rowIndex % 2 === 1 && !isRowHighlighted && 'bg-canvas/40',
                              isRowHighlighted
                                ? 'bg-brand-subtle'
                                : 'bg-surface group-hover/row:bg-brand-subtle/40',
                              column.fixed === 'left' &&
                                'shadow-[1px_0_0_0_rgb(var(--border-default))]',
                              column.fixed === 'right' &&
                                'shadow-[-1px_0_0_0_rgb(var(--border-default))]',
                              rowClassName?.(row, rowIndex),
                            )}
                          >
                            {cellInner}
                          </td>
                        );
                      })}
                    </tr>

                    {/* 展开详情子行：紧贴当前行下方 */}
                    {expandable && isExpanded ? (
                      <tr key={`${key}-expanded`} className="bg-canvas/40">
                        <td
                          colSpan={totalColumns}
                          className={cn(
                            isLastRow ? 'border-b-0' : 'border-b border-line/70',
                            'p-4 transition-colors',
                            sizeConfig.text,
                          )}
                        >
                          {expandable.expandedRowRender(row, rowIndex)}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
          </tbody>
        </table>

        {!loading && processedData.length === 0 ? (
          <div className="py-6">
            {empty ?? <EmptyState title={emptyText ?? t('table.empty')} description={emptyDescription} />}
          </div>
        ) : null}

        {loading && processedData.length > 0 ? (
          <div className="flex items-center justify-center gap-2 py-3 text-xs text-ink-3">
            <Icon name="refresh" size={13} spin />
            {t('table.loading')}
          </div>
        ) : null}
      </div>

      {footer ? (
        <div className="shrink-0 border-t border-line bg-surface px-4 py-2.5">{footer}</div>
      ) : null}
    </div>
  );
}

export const Table = forwardRef(TableInner) as <T>(
  props: TableProps<T> & { ref?: Ref<HTMLDivElement> },
) => ReactNode;
