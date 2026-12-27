import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { useDialogFocus } from './focusTrap';
import { useLocaleText } from '../locale';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  /** 抽屉内的说明文字（标题下方一行） */
  description?: ReactNode;
  /** 底部固定操作区（保存/取消） */
  footer?: ReactNode;
  /** 宽度（px），默认 480；角色授权树建议 520 */
  width?: number;
  maskClosable?: boolean;
  className?: string;
  children?: ReactNode;
}

/** 右侧抽屉：详情查看与「授权」这类内容较多的表单，比 Modal 更能容纳长列表。
 *  打开时焦点移入并圈定 Tab 循环、关闭后还原（与 Modal 同一套 useDialogFocus）。 */
export function Drawer({
  open,
  onClose,
  title,
  description,
  footer,
  width = 480,
  maskClosable = true,
  className,
  children,
}: DrawerProps) {
  const t = useLocaleText();
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open, panelRef);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      // 与 Modal 一致：叠层场景下阻止事件穿透到更早挂载的弹层
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-drawer" role="presentation">
      <div className="absolute inset-0 bg-mask" onClick={maskClosable ? onClose : undefined} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        className={cn(
          'absolute inset-y-0 right-0 flex max-w-full flex-col border-l border-line bg-surface shadow-popup animate-drawer-in',
          'focus:outline-none focus-visible:outline-none',
          className,
        )}
        style={{ width }}
      >
        <div
          className="flex shrink-0 items-start justify-between gap-3 border-b border-line py-4"
          style={{ paddingLeft: 'var(--modal-padding, 20px)', paddingRight: 'var(--modal-padding, 20px)' }}
        >
          <div className="min-w-0">
            {title ? <h2 className="truncate text-16 font-semibold text-ink">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-xs text-ink-3">{description}</p> : null}
          </div>
          <button
            type="button"
            aria-label={t('drawer.close')}
            onClick={onClose}
            className="-mr-1 shrink-0 rounded p-1 text-ink-3 transition-colors hover:bg-canvas hover:text-ink"
          >
            <Icon name="close" size={15} />
          </button>
        </div>
        <div
          className="min-h-0 flex-1 overflow-y-auto"
          style={{ padding: 'var(--modal-padding, 20px)' }}
        >
          {children}
        </div>
        {footer ? (
          <div
            className="flex shrink-0 items-center justify-end gap-2 border-t border-line py-3"
            style={{ paddingLeft: 'var(--modal-padding, 20px)', paddingRight: 'var(--modal-padding, 20px)' }}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
