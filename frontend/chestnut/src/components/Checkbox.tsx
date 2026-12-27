import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { fieldId } from './Field';
import type { ReactNode } from 'react';

export interface CheckboxProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** 半选态（树形父节点用），仅影响视觉 */
  indeterminate?: boolean;
  label?: ReactNode;
  name?: string;
  className?: string;
  value?: string;
}

/** 复选框：自绘以匹配管理端视觉，语义上用真实 button + role=checkbox */
export function Checkbox({
  checked,
  onChange,
  disabled,
  indeterminate,
  label,
  name,
  className,
  value,
}: CheckboxProps) {
  const on = checked || indeterminate;
  return (
    <label
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 select-none',
        disabled && 'cursor-not-allowed opacity-60',
        className,
      )}
    >
      <button
        type="button"
        role="checkbox"
        id={name ? fieldId(name) : undefined}
        data-value={value}
        aria-checked={indeterminate ? 'mixed' : checked}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={cn(
          'flex size-[16px] shrink-0 items-center justify-center rounded border transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
          on ? 'border-brand bg-brand text-brand-fg' : 'border-line bg-surface hover:border-brand/60',
        )}
      >
        {indeterminate ? (
          <span className="h-0.5 w-2 rounded-full bg-brand-fg" />
        ) : checked ? (
          <Icon name="check" size={11} strokeWidth={3} />
        ) : null}
      </button>
      {label ? <span className="text-13 leading-none text-ink">{label}</span> : null}
    </label>
  );
}
