/**
 * 设计器右键上下文菜单组件（ContextMenu）。
 * - 浮层走后台主题语义 token（§14.4：设计器外壳属后台主题区，不跟随大屏 data-screen-theme）
 * - Portal 挂载至 document.body（避免受画布 CSS scale 缩放污染）
 * - 视口边缘防溢出翻转
 * - 快捷键视觉标注与动作回调
 */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from 'chestnut';
import type { AlignMode, DistributeAxis } from './geometry';

export interface ContextMenuProps {
  x: number;
  y: number;
  selectedCount: number;
  hasLocked: boolean;
  allLocked: boolean;
  /** 可编组：选中 ≥2 个组件 */
  canGroup?: boolean;
  /** 可取消编组：选中中存在已编组组件 */
  hasGroup?: boolean;
  onClose: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onGroup?: () => void;
  onUngroup?: () => void;
  onToggleLock: () => void;
  onToggleHidden: () => void;
  onReorder: (action: 'up' | 'down' | 'top' | 'bottom') => void;
  onAlign?: (mode: AlignMode) => void;
  onDistribute?: (axis: DistributeAxis) => void;
  onSelectAll?: () => void;
}

export function ContextMenu({
  x,
  y,
  selectedCount,
  hasLocked,
  allLocked,
  canGroup,
  hasGroup,
  onClose,
  onDuplicate,
  onDelete,
  onGroup,
  onUngroup,
  onToggleLock,
  onToggleHidden,
  onReorder,
  onAlign,
  onDistribute,
  onSelectAll,
}: ContextMenuProps) {
  const { t } = useTranslation('editor');
  const menuRef = useRef<HTMLDivElement | null>(null);

  // 1. 点击外部或按 Esc 自动关闭
  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // 2. 视口边缘防溢出调整
  const menuWidth = 200;
  const menuHeight = selectedCount > 1 ? 380 : 280;
  const posX = x + menuWidth > window.innerWidth ? Math.max(10, x - menuWidth) : x;
  const posY = y + menuHeight > window.innerHeight ? Math.max(10, y - menuHeight) : y;

  const isMulti = selectedCount > 1;
  const isNone = selectedCount === 0;

  return createPortal(
    <div
      ref={menuRef}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{ left: posX, top: posY }}
      className="fixed z-[9999] w-48 rounded-lg bg-raised p-1.5 text-xs text-ink-2 border border-line shadow-2 animate-menu-in select-none"
    >
      {isNone ? (
        // 空白区域右键菜单
        <div>
          <MenuItem
            icon="check-circle"
            label={t('editor.ctx.selectAll')}
            shortcut="Ctrl+A"
            onClick={() => {
              onSelectAll?.();
              onClose();
            }}
          />
        </div>
      ) : (
        // 组件右键菜单
        <div className="space-y-0.5">
          <MenuItem
            icon="copy"
            label={isMulti ? t('editor.ctx.copyMulti', { count: selectedCount }) : t('editor.ctx.copyOne')}
            shortcut="Ctrl+D"
            onClick={() => {
              onDuplicate();
              onClose();
            }}
          />

          <MenuItem
            icon="trash"
            label={isMulti ? t('editor.ctx.deleteMulti', { count: selectedCount }) : t('editor.ctx.deleteOne')}
            shortcut="Del"
            danger
            disabled={allLocked}
            onClick={() => {
              onDelete();
              onClose();
            }}
          />

          <MenuDivider />

          <MenuItem
            icon="layout"
            label={t('editor.ctx.group')}
            shortcut="Ctrl+G"
            disabled={!canGroup}
            onClick={() => {
              onGroup?.();
              onClose();
            }}
          />
          <MenuItem
            icon="link"
            label={t('editor.ctx.ungroup')}
            shortcut="Ctrl+Shift+G"
            disabled={!hasGroup}
            onClick={() => {
              onUngroup?.();
              onClose();
            }}
          />

          <MenuDivider />

          <MenuItem
            icon={hasLocked ? 'unlock' : 'lock'}
            label={hasLocked ? t('editor.ctx.unlock') : t('editor.ctx.lock')}
            onClick={() => {
              onToggleLock();
              onClose();
            }}
          />

          <MenuItem
            icon="eye"
            label={t('editor.ctx.hide')}
            onClick={() => {
              onToggleHidden();
              onClose();
            }}
          />

          <MenuDivider />

          {/* 图层层级 */}
          <div className="px-2 py-1 text-10 font-semibold text-ink-3 tracking-wider">
            {t('editor.ctx.layerSection')}
          </div>
          <MenuItem
            icon="arrow-up"
            label={t('editor.ctx.top')}
            onClick={() => {
              onReorder('top');
              onClose();
            }}
          />
          <MenuItem
            icon="arrow-down"
            label={t('editor.ctx.bottom')}
            onClick={() => {
              onReorder('bottom');
              onClose();
            }}
          />
          <MenuItem
            icon="chevron-up"
            label={t('editor.ctx.up')}
            shortcut="]"
            onClick={() => {
              onReorder('up');
              onClose();
            }}
          />
          <MenuItem
            icon="chevron-down"
            label={t('editor.ctx.down')}
            shortcut="["
            onClick={() => {
              onReorder('down');
              onClose();
            }}
          />

          {/* 多选对齐与分布 */}
          {isMulti && (
            <>
              <MenuDivider />
              <div className="px-2 py-1 text-10 font-semibold text-ink-3 tracking-wider">
                {t('editor.ctx.alignSection')}
              </div>
              <div className="grid grid-cols-4 gap-1 p-1 bg-sunken rounded-md">
                <IconBtn icon="align-left" title={t('editor.ctx.alignLeft')} onClick={() => { onAlign?.('left'); onClose(); }} />
                <IconBtn icon="align-center" title={t('editor.ctx.alignHcenter')} onClick={() => { onAlign?.('hcenter'); onClose(); }} />
                <IconBtn icon="align-right" title={t('editor.ctx.alignRight')} onClick={() => { onAlign?.('right'); onClose(); }} />
                <IconBtn icon="align-top" title={t('editor.ctx.alignTop')} onClick={() => { onAlign?.('top'); onClose(); }} />
                <IconBtn icon="align-middle" title={t('editor.ctx.alignVcenter')} onClick={() => { onAlign?.('vcenter'); onClose(); }} />
                <IconBtn icon="align-bottom" title={t('editor.ctx.alignBottom')} onClick={() => { onAlign?.('bottom'); onClose(); }} />
                <IconBtn icon="distribute-h" title={t('editor.ctx.distributeH')} onClick={() => { onDistribute?.('h'); onClose(); }} />
                <IconBtn icon="distribute-v" title={t('editor.ctx.distributeV')} onClick={() => { onDistribute?.('v'); onClose(); }} />
              </div>
            </>
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}

function MenuItem({
  icon,
  label,
  shortcut,
  danger,
  disabled,
  onClick,
}: {
  icon?: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-left transition ${
        disabled
          ? 'opacity-40 cursor-not-allowed text-ink-dis'
          : danger
            ? 'hover:bg-danger-bg text-danger-fg active:bg-danger-bg'
            : 'hover:bg-hover hover:text-ink active:bg-active text-ink-2'
      }`}
    >
      <div className="flex items-center gap-2 truncate">
        {icon && <Icon name={icon} className="text-sm shrink-0 opacity-80" />}
        <span className="truncate">{label}</span>
      </div>
      {shortcut && (
        <span className="ml-2 font-mono text-10 text-ink-3 bg-sunken px-1 py-0.5 rounded-sm shrink-0">
          {shortcut}
        </span>
      )}
    </button>
  );
}

function IconBtn({ icon, title, onClick }: { icon: string; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      title={title}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className="p-1.5 rounded-sm flex items-center justify-center text-ink-2 hover:text-ink hover:bg-hover active:bg-active transition"
    >
      <Icon name={icon} className="text-xs" />
    </button>
  );
}

function MenuDivider() {
  return <div className="my-1 border-t border-line-subtle" />;
}
