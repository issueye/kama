import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface TooltipProps {
  /** 提示内容；为空串/null 时直接渲染 children，不生成浮层 */
  content: ReactNode;
  placement?: 'top' | 'bottom' | 'left' | 'right';
  /** 触发元素的包裹样式；图标按钮等需要 inline 布局时保持默认 */
  className?: string;
  /** 浮层提示框自定义样式类名 */
  tipClassName?: string;
  children: ReactNode;
}

const PLACE: Record<NonNullable<TooltipProps['placement']>, string> = {
  top: 'bottom-full left-1/2 mb-1.5 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-1.5 -translate-x-1/2',
  left: 'right-full top-1/2 mr-1.5 -translate-y-1/2',
  right: 'left-full top-1/2 ml-1.5 -translate-y-1/2',
};

/** 悬停多少毫秒后才显示（键盘 focus 立即显示）；避免扫过图标阵列时提示闪烁 */
const HOVER_DELAY = 150;

/**
 * 纯 CSS 悬浮提示（hover + focus-visible 显示），无定位计算、无 portal。
 * 只用于短文案：长内容请用 Modal / Drawer，避免溢出裁剪问题。
 */
export function Tooltip({
  content,
  placement = 'top',
  className,
  tipClassName,
  children,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  const showLater = (): void => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOpen(true), HOVER_DELAY);
  };
  const hideNow = (): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setOpen(false);
  };

  // 卸载时清掉未触发的定时器，避免回调命中已卸载组件
  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  if (!content) return <>{children}</>;
  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={showLater}
      onMouseLeave={hideNow}
      onFocusCapture={() => {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        setOpen(true);
      }}
      onBlurCapture={hideNow}
    >
      {children}
      {open ? (
        <span
          role="tooltip"
          className={cn(
            'pointer-events-none absolute z-popover whitespace-nowrap rounded bg-tip px-2 py-1 text-xs leading-snug text-tip-fg shadow-popup [&_*]:!text-tip-fg',
            PLACE[placement],
            tipClassName,
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
