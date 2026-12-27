import {
  cloneElement,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { Button } from './Button';
import { Icon } from './Icon';
import { useLocaleText } from '../locale';

export interface PopconfirmProps {
  title: ReactNode;
  description?: ReactNode;
  onConfirm?: () => unknown;
  onCancel?: () => void;
  confirmText?: string;
  cancelText?: string;
  /** 危险操作（标红确定按钮与警示图标） */
  danger?: boolean;
  icon?: ReactNode;
  placement?: 'top' | 'bottom' | 'left' | 'right';
  disabled?: boolean;
  className?: string;
  children: ReactElement;
}

/**
 * 气泡确认框（Popconfirm）：
 * 轻量级行内操作确认气泡，目标操作就近展示，避免弹出重型 Modal 打断用户操作心流。
 * - Portal 顶层挂载，不被表格/父容器 overflow 截断；
 * - 视口边缘防溢出翻转；
 * - 确定支持异步 Promise 与 loading 态；
 * - 点击外部与 Esc 键自动关闭。
 */
export function Popconfirm({
  title,
  description,
  onConfirm,
  onCancel,
  confirmText,
  cancelText,
  danger = true,
  icon,
  placement = 'top',
  disabled = false,
  className,
  children,
}: PopconfirmProps) {
  const t = useLocaleText();
  const confirm = confirmText ?? t('common.ok');
  const cancel = cancelText ?? t('common.cancel');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; actualPlacement: string }>({
    top: 0,
    left: 0,
    actualPlacement: placement,
  });

  const triggerRef = useRef<HTMLElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = (): void => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const popW = popoverRef.current?.offsetWidth || 230;
    const popH = popoverRef.current?.offsetHeight || 100;
    const gap = 8;

    let targetPlacement = placement;
    // 视口空间判断与自动翻转
    if (placement === 'top' && rect.top - popH - gap < 8 && window.innerHeight - rect.bottom > popH + gap) {
      targetPlacement = 'bottom';
    } else if (placement === 'bottom' && window.innerHeight - rect.bottom - popH - gap < 8 && rect.top > popH + gap) {
      targetPlacement = 'top';
    }

    let top = 0;
    let left = 0;

    if (targetPlacement === 'top') {
      top = rect.top - popH - gap;
      left = rect.left + rect.width / 2 - popW / 2;
    } else if (targetPlacement === 'bottom') {
      top = rect.bottom + gap;
      left = rect.left + rect.width / 2 - popW / 2;
    } else if (targetPlacement === 'left') {
      top = rect.top + rect.height / 2 - popH / 2;
      left = rect.left - popW - gap;
    } else if (targetPlacement === 'right') {
      top = rect.top + rect.height / 2 - popH / 2;
      left = rect.right + gap;
    }

    // 水平与垂直钳在视口内
    left = Math.max(8, Math.min(window.innerWidth - popW - 8, left));
    top = Math.max(8, Math.min(window.innerHeight - popH - 8, top));

    setCoords({ top, left, actualPlacement: targetPlacement });
  };

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, title, description]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };

    const handleScrollOrResize = (): void => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const handleConfirm = async (): Promise<void> => {
    if (busy) return;
    if (onConfirm) {
      const res = onConfirm();
      if (res && typeof (res as Promise<unknown>).then === 'function') {
        try {
          setBusy(true);
          await res;
          setOpen(false);
        } catch {
          // 异步操作失败保留气泡，便于重试
        } finally {
          setBusy(false);
        }
        return;
      }
    }
    setOpen(false);
  };

  const handleCancel = (): void => {
    if (busy) return;
    onCancel?.();
    setOpen(false);
  };

  const triggerNode = isValidElement(children)
    ? cloneElement(children as ReactElement<{ ref?: unknown; onClick?: (e: React.MouseEvent) => void }>, {
        ref: (node: HTMLElement | null) => {
          triggerRef.current = node;
          const origRef = (children as { ref?: unknown }).ref;
          if (typeof origRef === 'function') origRef(node);
          else if (origRef && typeof origRef === 'object' && 'current' in origRef) {
            (origRef as { current: unknown }).current = node;
          }
        },
        onClick: (e: React.MouseEvent) => {
          if (!disabled) {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }
          (children.props as { onClick?: (e: React.MouseEvent) => void }).onClick?.(e);
        },
      })
    : children;

  const defaultIcon = danger ? (
    <Icon name="warning" size={16} className="mt-0.5 shrink-0 text-danger" />
  ) : (
    <Icon name="info" size={16} className="mt-0.5 shrink-0 text-brand" />
  );

  const popoverStyle: CSSProperties = {
    position: 'fixed',
    top: coords.top,
    left: coords.left,
    zIndex: 'var(--z-popover)',
  };

  return (
    <>
      {triggerNode}
      {open
        ? createPortal(
            <div
              ref={popoverRef}
              role="alertdialog"
              aria-modal="true"
              style={popoverStyle}
              onMouseDown={(e) => e.stopPropagation()}
              className={cn(
                'w-[240px] max-w-[calc(100vw-16px)] rounded-xl border border-line bg-surface p-3 shadow-popup animate-menu-in',
                className,
              )}
            >
              <div className="flex items-start gap-2.5">
                {icon ?? defaultIcon}
                <div className="min-w-0 flex-1">
                  <div className="text-13 font-semibold text-ink leading-tight">{title}</div>
                  {description ? (
                    <div className="mt-1 text-xs leading-relaxed text-ink-3">{description}</div>
                  ) : null}
                </div>
              </div>

              <div className="mt-3 flex items-center justify-end gap-2">
                <Button size="sm" onClick={handleCancel} disabled={busy}>
                  {cancel}
                </Button>
                <Button
                  size="sm"
                  variant={danger ? 'danger' : 'primary'}
                  loading={busy}
                  onClick={() => void handleConfirm()}
                >
                  {confirm}
                </Button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
