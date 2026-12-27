import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { CONTROL_BASE, controlClass, CONTROL_INVALID, type ControlSize } from './internal';
import { fieldId } from './Field';
import { useLocaleText } from '../locale';

export interface MultiSelectOption<V extends string | number = string> {
  value: V;
  label: string;
  disabled?: boolean;
  optLabel?: string;
}

export interface MultiSelectProps<V extends string | number = string> {
  options: MultiSelectOption<V>[];
  /** 受控选中的值数组 */
  value?: V[];
  onChange?: (value: V[]) => void;
  placeholder?: string;
  size?: ControlSize;
  invalid?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  /** 开启下拉菜单内部搜索过滤 */
  searchable?: boolean;
  /** 触发框内最多显示的标签数，超出折叠为 +N，默认 2 */
  maxTagCount?: number;
  name?: string;
  id?: string;
  className?: string;
}

const MENU_MAX_HEIGHT = 280;

/**
 * 多选下拉选择框（MultiSelect）：
 * - 触发框内支持胶囊 Tag 展示、单项快捷删除与超出折叠 (+N)；
 * - 下拉弹层 Portal 顶层挂载，视口边缘防溢出翻转；
 * - 支持下拉内实时搜索过滤与「全选/清空」快捷控制；
 * - 选中状态支持复选勾选，切换选项不中断选择；
 * - 右侧下拉箭头与一键清空平滑切换。
 */
export function MultiSelect<V extends string | number = string>({
  options,
  value = [],
  onChange,
  placeholder,
  size = 'md',
  invalid,
  disabled,
  clearable = true,
  searchable = true,
  maxTagCount = 2,
  name,
  id,
  className,
}: MultiSelectProps<V>) {
  const t = useLocaleText();
  const resolvedPlaceholder = placeholder === undefined ? t('multiSelect.placeholder') : placeholder;
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [coords, setCoords] = useState<{ top: number; left: number; minWidth: number; maxHeight: number }>({
    top: 0,
    left: 0,
    minWidth: 0,
    maxHeight: MENU_MAX_HEIGHT,
  });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const listId = useId().replace(/[^a-zA-Z0-9-]/g, '');
  const selectedSet = new Set<V>(value);

  // 选项过滤
  const filtered = options.filter((opt) => {
    if (!keyword.trim()) return true;
    const q = keyword.trim().toLowerCase();
    return opt.label.toLowerCase().includes(q) || String(opt.value).toLowerCase().includes(q);
  });

  const updatePosition = (): void => {
    const anchor = rootRef.current;
    if (!anchor) return;

    const rect = anchor.getBoundingClientRect();
    const menuH = menuRef.current?.offsetHeight || 260;
    const menuW = menuRef.current?.offsetWidth || rect.width;

    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < Math.min(menuH, MENU_MAX_HEIGHT) && spaceAbove > spaceBelow;

    const maxHeight = Math.max(140, Math.min(MENU_MAX_HEIGHT, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, menuW);
    const left = Math.min(Math.max(rect.left, 8), Math.max(8, window.innerWidth - width - 8));
    const top = openUp ? rect.top - Math.min(menuH, maxHeight) - 4 : rect.bottom + 4;

    setCoords({ top, left, minWidth: rect.width, maxHeight });
  };

  useLayoutEffect(() => {
    if (open) {
      updatePosition();
      if (searchable) {
        setTimeout(() => searchInputRef.current?.focus(), 50);
      }
    }
  }, [open, keyword]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleResize = (): void => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('scroll', handleResize, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('scroll', handleResize, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open]);

  const toggleOption = (val: V): void => {
    const next = new Set<V>(value);
    if (next.has(val)) {
      next.delete(val);
    } else {
      next.add(val);
    }
    onChange?.(Array.from(next));
  };

  const removeValue = (val: V): void => {
    const next = value.filter((v) => v !== val);
    onChange?.(next);
  };

  const selectAll = (): void => {
    const next = new Set<V>(value);
    filtered.forEach((opt) => {
      if (!opt.disabled) next.add(opt.value);
    });
    onChange?.(Array.from(next));
  };

  const clearAll = (): void => {
    onChange?.([]);
  };

  const showClear = Boolean(clearable) && value.length > 0 && !disabled;

  // 获得已选的选项对象
  const selectedOptions = value
    .map((v) => options.find((o) => o.value === v) || { value: v, label: String(v) })
    .filter(Boolean);

  const visibleTags = selectedOptions.slice(0, maxTagCount);
  const hiddenTagCount = selectedOptions.length - maxTagCount;

  return (
    <div ref={rootRef} className={cn('group relative flex items-center', className)}>
      {name ? (
        <select name={name} multiple value={value.map(String)} onChange={() => {}} className="hidden" aria-hidden>
          {options.map((opt) => (
            <option key={String(opt.value)} value={String(opt.value)}>
              {opt.label}
            </option>
          ))}
        </select>
      ) : null}

      <button
        ref={triggerRef}
        type="button"
        id={id ?? (name ? fieldId(name) : undefined)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid || undefined}
        onClick={() => (open ? setOpen(false) : setOpen(true))}
        className={cn(
          CONTROL_BASE,
          controlClass(size),
          'flex cursor-pointer items-center text-left',
          size === 'lg' ? 'pr-8' : 'pr-7',
          invalid && CONTROL_INVALID,
          open && 'border-brand ring-2 ring-brand/15',
        )}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 overflow-hidden">
          {selectedOptions.length === 0 ? (
            <span className="truncate text-ink-3">{resolvedPlaceholder}</span>
          ) : (
            <>
              {visibleTags.map((opt) => (
                <span
                  key={String(opt.value)}
                  className="inline-flex max-w-[120px] items-center gap-0.5 rounded bg-brand-subtle px-1.5 py-0.5 text-11 font-medium text-ink-brand"
                >
                  <span className="truncate">{opt.label}</span>
                  {!disabled ? (
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label={t('multiSelect.remove', { label: opt.label })}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeValue(opt.value);
                      }}
                      className="cursor-pointer rounded-full p-0.5 hover:bg-brand/20 hover:text-ink-brand"
                    >
                      <Icon name="close" size={10} strokeWidth={2.4} />
                    </span>
                  ) : null}
                </span>
              ))}
              {hiddenTagCount > 0 ? (
                <span className="inline-flex items-center rounded bg-canvas px-1.5 py-0.5 text-11 font-medium text-ink-3">
                  +{hiddenTagCount}
                </span>
              ) : null}
            </>
          )}
        </div>
      </button>

      {/* 右侧下拉箭头与一键清空按钮 */}
      <div className="pointer-events-none absolute right-2 flex items-center justify-center">
        {showClear ? (
          <button
            type="button"
            aria-label={t('multiSelect.clear')}
            tabIndex={-1}
            className="pointer-events-auto rounded-full p-0.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink hidden group-hover:flex"
            onClick={(event) => {
              event.stopPropagation();
              clearAll();
            }}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Icon name="close" size={12} strokeWidth={2.2} />
          </button>
        ) : null}
        <Icon
          name="chevron-down"
          size={13}
          className={cn(
            'text-ink-3 transition-transform duration-150',
            open && 'rotate-180',
            showClear && 'group-hover:hidden',
          )}
        />
      </div>

      {open
        ? createPortal(
            <div
              ref={menuRef}
              style={{
                position: 'fixed',
                top: coords.top,
                left: coords.left,
                minWidth: Math.max(coords.minWidth, 200),
                zIndex: 'var(--z-popover)',
              }}
              className="overflow-hidden rounded-lg border border-line bg-surface shadow-popup animate-menu-in"
            >
              {searchable ? (
                <div className="border-b border-line p-2">
                  <div className="relative flex items-center">
                    <Icon name="search" size={13} className="pointer-events-none absolute left-2 text-ink-3" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                      placeholder={t('multiSelect.search')}
                      className="w-full rounded border border-line bg-canvas py-1 pl-6 pr-2 text-12 text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                </div>
              ) : null}

              {/* 快捷操作栏 */}
              <div className="flex items-center justify-between border-b border-line/60 bg-sunken/40 px-2.5 py-1 text-11 text-ink-3">
                <span>{t('multiSelect.selectedCount', { count: value.length })}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={selectAll}
                    className="text-ink-brand hover:underline"
                  >
                    {t('multiSelect.selectAll')}
                  </button>
                  <button
                    type="button"
                    onClick={clearAll}
                    className="text-ink-3 hover:text-ink hover:underline"
                  >
                    {t('multiSelect.clearShort')}
                  </button>
                </div>
              </div>

              {/* 选项列表 */}
              <div
                role="listbox"
                id={listId}
                style={{ maxHeight: coords.maxHeight - 80 }}
                className="overflow-y-auto py-1"
              >
                {filtered.length === 0 ? (
                  <div className="px-3 py-4 text-center text-13 text-ink-3">未找到匹配项</div>
                ) : (
                  filtered.map((opt) => {
                    const selected = selectedSet.has(opt.value);
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        disabled={opt.disabled}
                        onClick={() => toggleOption(opt.value)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-13 transition-colors',
                          'disabled:cursor-not-allowed disabled:opacity-50',
                          selected ? 'bg-brand-subtle/50 text-ink-brand font-medium' : 'text-ink hover:bg-hover',
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                        <span
                          className={cn(
                            'flex size-3.5 shrink-0 items-center justify-center rounded border transition-colors',
                            selected ? 'border-brand bg-brand text-brand-fg' : 'border-line bg-surface',
                          )}
                        >
                          {selected ? <Icon name="check" size={10} strokeWidth={3} /> : null}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
