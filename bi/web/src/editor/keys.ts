/**
 * 设计器快捷键（DOC-03 §6.4）。
 * 输入框（input/textarea/select/contenteditable）聚焦时全部跳过，Ctrl+S 除外；
 * 键盘可用性：删除/撤销/重做/方向键微调/复制粘贴/保存/取消选中/层级。
 */
import { useEffect } from 'react';

export interface ShortcutHandlers {
  onDelete: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCut?: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDuplicate: () => void;
  onNudge: (dx: number, dy: number) => void;
  onSelectAll: () => void;
  onSave: () => void;
  onEscape: () => void;
  onRaise: () => void;
  onLower: () => void;
  /** 编组（Ctrl+G）：≥2 个选中组件成组 */
  onGroup?: () => void;
  /** 取消编组（Ctrl+Shift+G） */
  onUngroup?: () => void;
  enabled?: () => boolean;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

export function useDesignerShortcuts(handlers: ShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (handlers.enabled && !handlers.enabled()) return;
      const mod = e.ctrlKey || e.metaKey;
      // Ctrl+S 即使在输入框内也生效（DOC-03 §6.4）
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handlers.onSave();
        return;
      }
      if (isTypingTarget(e.target)) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handlers.onDelete();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handlers.onUndo();
        return;
      }
      if ((mod && e.key.toLowerCase() === 'z' && e.shiftKey) || (mod && e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        handlers.onRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'x') {
        e.preventDefault();
        handlers.onCut?.();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        handlers.onCopy();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        handlers.onPaste();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handlers.onDuplicate();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handlers.onSelectAll();
        return;
      }
      if (mod && e.key.toLowerCase() === 'g' && !e.shiftKey) {
        e.preventDefault();
        handlers.onGroup?.();
        return;
      }
      if (mod && e.key.toLowerCase() === 'g' && e.shiftKey) {
        e.preventDefault();
        handlers.onUngroup?.();
        return;
      }
      if (e.key === 'Escape') {
        handlers.onEscape();
        return;
      }
      if (e.key === '[') {
        handlers.onLower();
        return;
      }
      if (e.key === ']') {
        handlers.onRaise();
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        handlers.onNudge(0, -step);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handlers.onNudge(0, step);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlers.onNudge(-step, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handlers.onNudge(step, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlers]);
}
