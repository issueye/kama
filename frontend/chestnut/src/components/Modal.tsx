import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { useDialogFocus } from './focusTrap';
import { useLocaleText } from '../locale';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  /** 底部操作区；省略则不渲染底栏 */
  footer?: ReactNode;
  /** 宽度档位：sm=确认类、md=常规表单、lg=复杂表单/预览 */
  width?: 'sm' | 'md' | 'lg' | 'xl';
  /** 点击遮罩是否关闭（表单弹窗应设 false，避免误触丢失输入） */
  maskClosable?: boolean;
  /** 右上角关闭按钮 */
  closable?: boolean;
  className?: string;
  children?: ReactNode;
}

const WIDTH: Record<NonNullable<ModalProps['width']>, string> = {
  sm: 'max-w-[400px]',
  md: 'max-w-[560px]',
  lg: 'max-w-[760px]',
  xl: 'max-w-[1040px]',
};

/**
 * 模态框：portal 到 body、Esc 关闭、遮罩点击关闭（可关）、内容区滚动、打开时锁 body 滚动。
 * 打开时焦点移入弹窗并圈定 Tab 循环，关闭后焦点还原到触发元素（useDialogFocus）。
 * 同一时刻多个 Modal 叠加时，各自管理自己的 Esc 监听（后挂载者优先）。
 */
export function Modal({
  open,
  onClose,
  title,
  footer,
  width = 'md',
  maskClosable = true,
  closable = true,
  className,
  children,
}: ModalProps) {
  const t = useLocaleText();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open, dialogRef);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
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
    <div
      className="fixed inset-0 z-modal flex items-start justify-center overflow-y-auto p-4 sm:items-center"
      role="presentation"
    >
      <div
        className="fixed inset-0 bg-mask"
        onClick={maskClosable ? onClose : undefined}
        aria-hidden
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        className={cn(
          'relative my-auto flex max-h-[86vh] w-full flex-col rounded-xl border border-line bg-surface shadow-popup animate-modal-in',
          'focus:outline-none focus-visible:outline-none',
          WIDTH[width],
          className,
        )}
      >
        {title ? (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-line py-3.5"
            style={{ paddingLeft: 'var(--modal-padding, 20px)', paddingRight: 'var(--modal-padding, 20px)' }}
          >
            <h2 className="min-w-0 truncate text-16 font-semibold text-ink">{title}</h2>
            {closable ? (
              <button
                type="button"
                aria-label={t('modal.close')}
                onClick={onClose}
                className="-mr-1 rounded p-1 text-ink-3 transition-colors hover:bg-canvas hover:text-ink"
              >
                <Icon name="close" size={15} />
              </button>
            ) : null}
          </div>
        ) : null}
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
