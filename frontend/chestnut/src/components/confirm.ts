/**
 * 命令式二次确认（删除、发布、离开脏表单等）。
 *
 *   const ok = await confirm({ title: '删除大屏', content: '删除后不可恢复', danger: true });
 *   if (!ok) return;
 *
 * 用 createElement 手写而非 .tsx：调用方只需一个函数，无需维护 open 状态，
 * 且同一时刻只会存在一个确认框（后一次调用会把前一次按「取消」结束）。
 */
import { createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Button } from './Button';
import { Modal } from './Modal';
import { localeText } from '../locale';

export interface ConfirmOptions {
  title: ReactNode;
  /** 正文；删除类操作必须写清后果（DOC-01 §9 场景验收要求） */
  content?: ReactNode;
  okText?: string;
  cancelText?: string;
  /** 危险操作：确认按钮变红并显示警示图标 */
  danger?: boolean;
  width?: 'sm' | 'md';
}

interface DialogProps extends ConfirmOptions {
  onFinish: (value: boolean) => void;
}

function ConfirmDialog({
  title,
  content,
  okText,
  cancelText,
  danger,
  width = 'sm',
  onFinish,
}: DialogProps) {
  const ok = okText ?? localeText('common.ok');
  const cancel = cancelText ?? localeText('common.cancel');
  return createElement(
    Modal,
    {
      open: true,
      width,
      maskClosable: !danger,
      onClose: () => onFinish(false),
      title: createElement(
        'span',
        { className: 'flex items-center gap-2' },
        danger ? createElement(Icon, { name: 'warning', size: 16, className: 'text-danger' }) : null,
        title,
      ),
      footer: createElement(
        'div',
        { className: 'flex items-center gap-2' },
        createElement(Button, { key: 'cancel', onClick: () => onFinish(false) }, cancel),
        createElement(
          Button,
          {
            key: 'ok',
            variant: danger ? 'danger' : 'primary',
            autoFocus: true,
            onClick: () => onFinish(true),
          },
          ok,
        ),
      ),
    },
    content ? createElement('div', { className: cn('text-13 leading-relaxed text-ink-2') }, content) : null,
  );
}

let host: { el: HTMLDivElement; root: Root } | null = null;
/** 当前未决的确认框；再次调用 confirm 时先按取消结束它 */
let pendingFinish: ((value: boolean) => void) | null = null;

function ensureHost(): { el: HTMLDivElement; root: Root } {
  if (host) return host;
  const el = document.createElement('div');
  el.setAttribute('data-confirm-host', '');
  document.body.appendChild(el);
  host = { el, root: createRoot(el) };
  return host;
}

function teardown(): void {
  if (!host) return;
  const { el, root } = host;
  host = null;
  root.unmount();
  el.remove();
}

/** 弹出确认框，返回用户是否点击了确认 */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  pendingFinish?.(false);

  return new Promise<boolean>((resolve) => {
    const { root } = ensureHost();
    const finish = (value: boolean): void => {
      pendingFinish = null;
      teardown();
      resolve(value);
    };
    pendingFinish = finish;
    root.render(createElement(ConfirmDialog, { key: 'confirm', ...options, onFinish: finish }));
  });
}
