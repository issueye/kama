import { useEffect, useRef, useState } from 'react';
import { cn } from '../utils/cn';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { CONTROL_BASE, controlClass, CONTROL_INVALID, type ControlSize } from './internal';
import { useLocaleText } from '../locale';

export interface ComboInputOption {
  value: string;
  label?: string;
}

export interface ComboInputProps {
  /** 受控值；即输入框内容本身 */
  value: string;
  onChange: (value: string) => void;
  /** 候选选项（自绘下拉供快捷选择）；不传时退化为纯输入框 */
  options?: ComboInputOption[];
  placeholder?: string;
  size?: ControlSize;
  invalid?: boolean;
  /** 显示尾部清除按钮 */
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * 可下拉选择、也可自由键入的组合框（自绘过滤下拉，样式走设计 token）。
 * 典型场景：字段槽位既要从候选字段中选，也要允许手输 jsonPath——
 * 数据集返回的可能是行数组也可能是嵌套对象，元数据未必枚举得出全部路径。
 *
 * 交互：聚焦/点击展开候选，按输入内容过滤；↑↓ 高亮、Enter 选中、Esc 关闭、
 * 点击外部关闭；键入即时触发 onChange（自由输入始终合法，候选仅是快捷方式）。
 */
export function ComboInput({
  value,
  onChange,
  options,
  placeholder,
  size,
  invalid,
  clearable,
  disabled,
  className,
}: ComboInputProps) {
  const t = useLocaleText();
  const theme = useTheme();
  const resolvedSize = size ?? theme.size ?? 'md';
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const query = value.trim().toLowerCase();
  const filtered = (options ?? []).filter(
    (o) => !query || o.value.toLowerCase().includes(query) || (o.label ?? '').toLowerCase().includes(query),
  );

  // 点击面板外部关闭下拉
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // 键盘高亮跟随滚动
  useEffect(() => {
    const item = listRef.current?.children[highlight];
    item?.scrollIntoView({ block: 'nearest' });
  }, [highlight, open]);

  const commit = (v: string): void => {
    onChange(v);
    setOpen(false);
    setHighlight(-1);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (disabled) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) {
          setOpen(true);
          setHighlight(filtered.length > 0 ? 0 : -1);
        } else {
          setHighlight((h) => Math.min(filtered.length - 1, h + 1));
        }
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlight((h) => Math.max(0, h - 1));
        break;
      case 'Enter':
        if (open && highlight >= 0 && filtered[highlight]) {
          e.preventDefault();
          commit(filtered[highlight].value);
        }
        break;
      case 'Escape':
        setOpen(false);
        setHighlight(-1);
        break;
    }
  };

  const showPanel = open && !disabled && filtered.length > 0;

  return (
    <div ref={rootRef} className={cn('group relative flex items-center', className)}>
      <input
        type="text"
        role="combobox"
        aria-expanded={showPanel}
        aria-autocomplete="list"
        disabled={disabled}
        aria-invalid={invalid || undefined}
        value={value}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHighlight(-1);
        }}
        onKeyDown={onKeyDown}
        className={cn(
          CONTROL_BASE,
          controlClass(resolvedSize),
          'w-full cursor-text',
          resolvedSize === 'lg' ? 'pr-8' : 'pr-7',
          invalid && CONTROL_INVALID,
        )}
      />
      {/* 右侧图标区：下拉箭头与清除按钮平滑切换 */}
      <div className="absolute right-2 flex items-center justify-center">
        {clearable && value !== '' && !disabled ? (
          <button
            type="button"
            aria-label={t('comboInput.clear')}
            tabIndex={-1}
            className="rounded-full p-0.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink hidden group-hover:flex"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => commit('')}
          >
            <Icon name="close" size={12} strokeWidth={2.2} />
          </button>
        ) : null}
        <button
          type="button"
          tabIndex={-1}
          aria-label={t('comboInput.expand')}
          disabled={disabled}
          className={cn(
            'flex h-5 w-5 items-center justify-center rounded text-ink-3 transition-colors hover:bg-hover hover:text-ink disabled:opacity-40',
            clearable && value !== '' && !disabled && 'group-hover:hidden',
          )}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (disabled) return;
            setOpen((o) => !o);
            setHighlight(-1);
          }}
        >
          <Icon name="chevron-down" size={13} className={cn('transition-transform duration-150', open && 'rotate-180')} />
        </button>
      </div>
      {showPanel ? (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded border border-line bg-surface py-1 shadow-lg"
        >
          {filtered.map((o, i) => (
            <li key={o.value}>
              <button
                type="button"
                role="option"
                aria-selected={i === highlight}
                className={cn(
                  'flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors',
                  i === highlight ? 'bg-brand/15 text-ink-brand' : 'text-ink-2 hover:bg-canvas',
                )}
                onMouseDown={(e) => {
                  // 阻止 input 失焦先于选中触发
                  e.preventDefault();
                  commit(o.value);
                }}
                onMouseEnter={() => setHighlight(i)}
              >
                <span className="truncate font-mono">{o.value}</span>
                {o.label && o.label !== o.value ? (
                  <span className="shrink-0 text-[10px] text-ink-3">{o.label}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
