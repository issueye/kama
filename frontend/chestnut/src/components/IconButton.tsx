import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Tooltip } from './Tooltip';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 图标名（必填，Icon 的 name） */
  icon: string;
  /** 无障碍标签：必填，DOC-03 §8 要求图标按钮有 aria-label */
  label: string;
  variant?: 'default' | 'ghost' | 'danger' | 'brand';
  size?: 'sm' | 'md';
  /** 悬停提示文案，默认取 label */
  tooltip?: string | null;
}

const VARIANT: Record<NonNullable<IconButtonProps['variant']>, string> = {
  default:
    'border border-line bg-surface text-ink-2 hover:border-brand/50 hover:text-ink-brand active:bg-brand-subtle',
  ghost: 'text-ink-3 hover:bg-canvas hover:text-ink active:bg-brand-subtle',
  danger: 'border border-line bg-surface text-ink-2 hover:border-danger-border hover:text-danger active:bg-danger-bg',
  brand: 'border border-brand/40 bg-brand-subtle text-ink-brand hover:bg-brand-subtle active:bg-brand-subtle',
};

/** 图标按钮：表格行操作、工具栏用；tooltip=null 可关闭悬浮提示 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, variant = 'default', size = 'md', tooltip, className, ...rest },
  ref,
) {
  const button = (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
        'disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'size-6' : 'size-7',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 13 : 15} />
    </button>
  );
  if (tooltip === null) return button;
  return <Tooltip content={tooltip ?? label}>{button}</Tooltip>;
});
