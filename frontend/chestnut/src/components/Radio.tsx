import { cn } from '../utils/cn';
import { fieldId } from './Field';
import type { ReactNode } from 'react';

export interface RadioOption<V extends string | number = string> {
  value: V;
  label: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps<V extends string | number = string> {
  options: RadioOption<V>[];
  value?: V;
  onChange?: (value: V) => void;
  disabled?: boolean;
  /** 每项之间的排布方向 */
  direction?: 'row' | 'column';
  name?: string;
  className?: string;
}

/** 单选组：内部用 role=radio 的按钮，保证键盘 Tab 可达 */
export function Radio<V extends string | number = string>({
  options,
  value,
  onChange,
  disabled,
  direction = 'row',
  name,
  className,
}: RadioGroupProps<V>) {
  return (
    <div
      role="radiogroup"
      className={cn('flex gap-4', direction === 'row' ? 'flex-row flex-wrap' : 'flex-col', className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <label
            key={String(option.value)}
            className={cn(
              'inline-flex cursor-pointer items-center gap-2 select-none',
              (disabled || option.disabled) && 'cursor-not-allowed opacity-60',
            )}
          >
            <button
              type="button"
              role="radio"
              aria-checked={active}
              id={name ? fieldId(`${name}-${String(option.value)}`) : undefined}
              disabled={disabled || option.disabled}
              onClick={() => onChange?.(option.value)}
              className={cn(
                'flex size-[16px] shrink-0 items-center justify-center rounded-full border transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
                active ? 'border-brand' : 'border-line hover:border-brand/60',
              )}
            >
              {active ? <span className="size-2 rounded-full bg-brand" /> : null}
            </button>
            <span className="text-13 leading-none text-ink">{option.label}</span>
          </label>
        );
      })}
    </div>
  );
}
