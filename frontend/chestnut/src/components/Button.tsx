import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'default' | 'ghost' | 'danger' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-brand-fg shadow-sm hover:bg-brand-hover active:bg-brand-press disabled:bg-brand-hover/40 disabled:text-brand-fg/70 disabled:hover:bg-brand-hover/40',
  default:
    'border border-line bg-surface text-ink hover:border-brand/50 hover:text-ink-brand active:bg-brand-subtle disabled:border-line disabled:bg-surface disabled:text-ink-3 disabled:hover:border-line disabled:hover:text-ink-3 disabled:hover:bg-surface',
  ghost:
    'bg-transparent text-ink-2 hover:bg-brand-subtle hover:text-ink-brand active:bg-brand-subtle disabled:text-ink-3 disabled:hover:bg-transparent disabled:hover:text-ink-3',
  danger:
    'bg-danger-solid text-on-solid shadow-sm hover:bg-danger-solid-hover active:bg-danger-solid-hover disabled:bg-danger-solid/40 disabled:text-on-solid/70 disabled:hover:bg-danger-solid/40',
  outline:
    'border border-brand/40 bg-transparent text-ink-brand hover:bg-brand-subtle active:bg-brand-subtle disabled:border-line disabled:text-ink-3 disabled:hover:border-line disabled:hover:text-ink-3 disabled:hover:bg-transparent',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-7 gap-1 px-2.5 text-xs',
  md: 'h-8 gap-1.5 px-3.5 text-13',
  lg: 'h-10 gap-2 px-5 text-sm',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** 加载中：显示 spinner 并禁用交互，宽度保持不变避免布局跳动 */
  loading?: boolean;
  /** 尾部图标名（如箭头、下拉指示），与 icon（头部）互不冲突 */
  iconEnd?: string;
  /** 头部图标名 */
  icon?: string;
  /** 块级按钮，撑满父容器 */
  block?: boolean;
  children?: ReactNode;
}

/**
 * 管理端按钮。
 * 受控语义：loading 为真时自动禁用并把 aria-busy 标上，调用方不必自己加 disabled。
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'default',
    size,
    loading = false,
    icon,
    iconEnd,
    block,
    className,
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  const theme = useTheme();
  const resolvedSize = size ?? theme.size ?? 'md';

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded font-medium transition-colors disabled:cursor-not-allowed',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
        VARIANT[variant],
        SIZE[resolvedSize],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={resolvedSize === 'lg' ? 16 : 13} /> : icon ? <Icon name={icon} size={resolvedSize === 'sm' ? 13 : 15} /> : null}
      {children}
      {iconEnd && !loading ? <Icon name={iconEnd} size={resolvedSize === 'sm' ? 13 : 15} /> : null}
    </button>
  );
});
