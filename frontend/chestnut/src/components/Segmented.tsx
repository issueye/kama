import { useState, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';

export interface SegmentedOption<V extends string | number = string | number> {
  value: V;
  label?: ReactNode;
  icon?: string;
  disabled?: boolean;
  className?: string;
}

export type SegmentedRawOption<V extends string | number = string | number> = V | SegmentedOption<V>;

export interface SegmentedProps<V extends string | number = string | number> {
  options: SegmentedRawOption<V>[];
  value?: V;
  defaultValue?: V;
  onChange?: (value: V) => void;
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  name?: string;
}

function normalizeOption<V extends string | number>(raw: SegmentedRawOption<V>): SegmentedOption<V> {
  if (typeof raw === 'object' && raw !== null && 'value' in raw) {
    return raw as SegmentedOption<V>;
  }
  return { value: raw as V, label: String(raw) };
}

const SIZE_CONTAINER = {
  sm: 'h-7 p-0.5 text-xs',
  md: 'h-8 p-0.5 text-13',
  lg: 'h-10 p-1 text-sm',
};

const SIZE_ITEM = {
  sm: 'h-5.5 px-2.5 rounded-sm',
  md: 'h-6.5 px-3 rounded-md',
  lg: 'h-8 px-4 rounded-md',
};

/**
 * 分段控制器（Segmented）：
 * 比 Tabs 更加紧凑的胶囊切换器，常用于图表类型切换、视图模式切换、区间跨度选择等。
 * - 样式完全走设计 Token，明暗模式自适应；
 * - 支持图标、文本与图文混排；
 * - 键盘方向键循环导航、Enter 选中。
 */
export function Segmented<V extends string | number = string | number>({
  options,
  value,
  defaultValue,
  onChange,
  size = 'md',
  block,
  disabled = false,
  ariaLabel,
  className,
  name,
}: SegmentedProps<V>) {
  const normOptions = options.map(normalizeOption);
  const firstEnabled = normOptions.find((o) => !o.disabled)?.value;

  const [innerVal, setInnerVal] = useState<V>(() => {
    if (value !== undefined) return value;
    if (defaultValue !== undefined) return defaultValue;
    return (firstEnabled ?? normOptions[0]?.value) as V;
  });

  const currentVal = value !== undefined ? value : innerVal;

  const commit = (nextVal: V): void => {
    if (disabled) return;
    if (value === undefined) {
      setInnerVal(nextVal);
    }
    onChange?.(nextVal);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || normOptions.length === 0) return;
    const enabledList = normOptions.filter((o) => !o.disabled);
    if (enabledList.length === 0) return;

    const currentIdx = enabledList.findIndex((o) => o.value === currentVal);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = enabledList[(currentIdx + 1) % enabledList.length];
      if (next) commit(next.value);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = enabledList[(currentIdx - 1 + enabledList.length) % enabledList.length];
      if (prev) commit(prev.value);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={handleKeyDown}
      className={cn(
        'inline-flex select-none items-center rounded-lg border border-line bg-sunken transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
        block && 'flex w-full',
        disabled && 'cursor-not-allowed opacity-60',
        SIZE_CONTAINER[size],
        className,
      )}
    >
      {normOptions.map((opt) => {
        const active = opt.value === currentVal;
        const itemDisabled = disabled || Boolean(opt.disabled);

        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            name={name}
            aria-checked={active}
            disabled={itemDisabled}
            onClick={() => commit(opt.value)}
            className={cn(
              'relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-all duration-150',
              'focus:outline-none',
              block && 'flex-1',
              SIZE_ITEM[size],
              itemDisabled && 'cursor-not-allowed opacity-50',
              active
                ? 'bg-surface text-ink shadow-1'
                : 'text-ink-2 hover:text-ink hover:bg-surface/50 active:bg-surface/70',
              opt.className,
            )}
          >
            {opt.icon ? <Icon name={opt.icon} size={size === 'sm' ? 13 : 14} className="shrink-0" /> : null}
            {opt.label !== undefined ? <span>{opt.label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
