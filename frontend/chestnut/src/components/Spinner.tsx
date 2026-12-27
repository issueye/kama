import { cn } from '../utils/cn';

export interface SpinnerProps {
  /** 直径（px） */
  size?: number;
  className?: string;
  /** 无障碍文本；缺省视为装饰性元素 */
  label?: string;
}

/** 旋转指示器：纯 CSS border 动画，避免任何图标依赖 */
export function Spinner({ size = 16, className, label }: SpinnerProps) {
  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label}
      className={cn(
        'inline-block shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent opacity-80',
        className,
      )}
      style={{ width: size, height: size, borderWidth: Math.max(1.5, size / 9) }}
    />
  );
}
