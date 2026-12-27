import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { useLocaleText } from '../locale';

export interface DropdownItem {
  key: string;
  label?: ReactNode;
  icon?: string;
  danger?: boolean;
  disabled?: boolean;
  /** 分隔线：在该项之前插入一条横线，或作为独立分割线项 */
  divider?: boolean;
  /** 项类型：普通菜单项（item）或纯分割线（divider） */
  type?: 'item' | 'divider';
  onSelect?: () => void;
}

export interface DropdownProps {
  items: DropdownItem[];
  /** 触发器内容（按钮等）；组件会包一层点击切换 */
  trigger: ReactNode;
  /** 触发器无文字时（例如只有一个色点）用它补上可访问名称 */
  triggerLabel?: string;
  align?: 'left' | 'right';
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
}

/**
 * 下拉菜单：表格行操作、用户菜单、批量操作。
 * - Portal 顶层挂载（避免被表格等父容器 overflow: auto/hidden 截断）
 * - 视口边缘防溢出智能翻转
 * - 点击外部与 Esc 关闭；菜单项 onSelect 执行后自动收起。
 */
export function Dropdown({
  items,
  trigger,
  triggerLabel,
  align = 'right',
  disabled,
  className,
  menuClassName,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const updatePosition = () => {
    if (!rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    // 菜单已挂载时用实测尺寸（长文案/分组会撑高菜单），未挂载时按项数估算兜底首帧
    const menuWidth = menuRef.current?.offsetWidth || 160;
    const menuHeight = menuRef.current?.offsetHeight || items.length * 36 + 16;

    // 水平位置计算
    let left = align === 'right' ? rect.right - menuWidth : rect.left;
    if (left + menuWidth > window.innerWidth - 8) {
      left = window.innerWidth - menuWidth - 8;
    }
    if (left < 8) left = 8;

    // 垂直位置计算（防溢出翻转）
    let top = rect.bottom + 4;
    if (rect.bottom + menuHeight > window.innerHeight - 8 && rect.top - menuHeight > 8) {
      top = rect.top - menuHeight - 4;
    }

    setCoords({ top, left });
  };

  // 菜单挂载后按实测尺寸再定位一次：首帧的估算可能在翻转判断上误判
  useLayoutEffect(() => {
    if (open) updatePosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, items.length, align]);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    if (!open) {
      updatePosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };

    const handleScrollOrResize = (): void => {
      updatePosition();
    };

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
  }, [open, items.length, align]);

  return (
    <div ref={rootRef} className={cn('relative inline-flex', className)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
        disabled={disabled}
        onClick={handleToggle}
        className="inline-flex items-center disabled:cursor-not-allowed disabled:opacity-50"
      >
        {trigger}
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              /* 层级归 token 体系（--z-popover），不再硬编码，保证与 toast/modal 的既定次序 */
              zIndex: 'var(--z-popover)',
            }}
            className={cn(
              'min-w-[148px] overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-2xl backdrop-blur-xl animate-menu-in',
              menuClassName,
            )}
          >
            {items.map((item, index) => {
              const isDivider =
                item.type === 'divider' || (item.divider && (!item.label || item.label === ''));

              if (isDivider) {
                return (
                  <div
                    key={item.key || `divider-${index}`}
                    role="separator"
                    className="my-1 h-px bg-line"
                  />
                );
              }

              return (
                <div key={item.key}>
                  {item.divider && index > 0 ? (
                    <div role="separator" className="my-1 h-px bg-line" />
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    data-dropdown-item="true"
                    disabled={item.disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                      item.onSelect?.();
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 text-left text-13 transition-colors',
                      'hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50',
                      item.danger ? 'text-danger hover:bg-danger-bg' : 'text-ink',
                    )}
                  >
                    {item.icon ? <Icon name={item.icon} size={14} className="shrink-0 opacity-80" /> : null}
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  </button>
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}

/** 常见触发器：三点按钮。给 Dropdown 的 trigger 用 */
export function DropdownTrigger({ label }: { label?: string }) {
  const t = useLocaleText();
  return (
    <span className="inline-flex size-7 items-center justify-center rounded border border-line bg-surface text-ink-2 transition-colors hover:border-brand/50 hover:text-ink-brand">
      <Icon name="more" size={15} strokeWidth={2.4} aria-label={label ?? t('dropdown.more')} />
    </span>
  );
}
