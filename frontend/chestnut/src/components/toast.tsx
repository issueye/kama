/**
 * 命令式全局提示（DOC-03 §5 / FR-WEB-02）。
 * 与 api/http.ts 配合：拦截器里所有非静默业务错误都通过这里呈现，页面层不需要自己写 toast。
 *
 * 实现要点：
 * - 自建 portal 容器（挂在 document.body），因此可以在组件树之外调用；
 * - 最大条数限制，超出时挤掉最早的一条，避免批量取数失败时刷屏；
 * - error 停留更久（需要读 traceId），success 最短。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Icon, type IconName } from './Icon';
import { cn } from '../utils/cn';
import { useLocaleText } from '../locale';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastOptions {
  /** 停留时长（毫秒），0 表示不自动消失（需手动 dismiss） */
  duration?: number;
  /** 同 key 的提示只保留最新一条，用于高频操作（如自动保存） */
  key?: string;
}

interface ToastItem {
  id: number;
  type: ToastType;
  message: ReactNode;
  duration: number;
  key?: string;
}

/** 默认停留时长：error 需要用户读完原因，故更长 */
const DEFAULT_DURATION: Record<ToastType, number> = {
  success: 2200,
  info: 2600,
  warning: 3200,
  error: 4500,
};

/** 同屏最多保留的条数 */
const MAX_VISIBLE = 5;

const ICON_OF: Record<ToastType, IconName> = {
  success: 'success',
  error: 'error',
  info: 'info',
  warning: 'warning',
};

const TONE_OF: Record<ToastType, string> = {
  success: 'text-success',
  error: 'text-danger',
  info: 'text-ink-brand',
  warning: 'text-warning',
};

let seq = 0;
let items: ToastItem[] = [];
const listeners = new Set<(items: ToastItem[]) => void>();

function emit(): void {
  listeners.forEach((fn) => fn(items));
}

function push(type: ToastType, message: ReactNode, options: ToastOptions | number): number {
  const opts: ToastOptions = typeof options === 'number' ? { duration: options } : options;
  const item: ToastItem = {
    id: ++seq,
    type,
    message,
    duration: opts.duration ?? DEFAULT_DURATION[type],
    key: opts.key,
  };
  // 同 key 去重：先移除旧的，再插到最前
  items = [item, ...items.filter((t) => !item.key || t.key !== item.key)].slice(0, MAX_VISIBLE);
  emit();
  return item.id;
}

function dismiss(id: number): void {
  items = items.filter((t) => t.id !== id);
  emit();
}

function ToastCard({ item }: { item: ToastItem }): ReactNode {
  const t = useLocaleText();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (item.duration <= 0) return;
    const hide = window.setTimeout(() => setLeaving(true), item.duration);
    const dead = window.setTimeout(() => dismiss(item.id), item.duration + 200);
    return () => {
      window.clearTimeout(hide);
      window.clearTimeout(dead);
    };
  }, [item.duration, item.id]);

  return (
    <div
      role="status"
      className={cn(
        'pointer-events-auto flex max-w-[min(90vw,460px)] items-start gap-2.5 rounded-lg border border-line bg-surface px-3.5 py-2.5 shadow-popup transition-all duration-200',
        leaving ? '-translate-y-1 opacity-0' : 'animate-toast-in',
      )}
    >
      <Icon name={ICON_OF[item.type]} size={17} className={cn('mt-0.5 shrink-0', TONE_OF[item.type])} />
      <div className="min-w-0 flex-1 text-13 leading-relaxed break-words">{item.message}</div>
      <button
        type="button"
        aria-label={t('toast.close')}
        onClick={() => dismiss(item.id)}
        className="-mr-1 shrink-0 rounded p-1 text-ink-3 transition-colors hover:bg-canvas hover:text-ink-2"
      >
        <Icon name="close" size={13} />
      </button>
    </div>
  );
}

function ToastManager(): ReactNode {
  const [list, setList] = useState<ToastItem[]>(items);
  useEffect(() => {
    listeners.add(setList);
    return () => {
      listeners.delete(setList);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-toast flex flex-col items-center gap-2 px-4">
      {list.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}

let host: Root | null = null;

/** 惰性挂载容器：首次调用 toast 时才创建 DOM 节点 */
function ensureHost(): void {
  if (host) return;
  const el = document.createElement('div');
  el.setAttribute('data-toast-host', '');
  document.body.appendChild(el);
  host = createRoot(el);
  host.render(<ToastManager />);
}

function show(type: ToastType, message: ReactNode, options: ToastOptions | number = {}): number {
  ensureHost();
  return push(type, message, options);
}

/**
 * 全局提示入口（命令式，任意位置可调用）：
 *   toast.success('保存成功')
 *   toast.error(new Error('x'))            // Error 会自动取 message
 *   toast.error('发布失败', { duration: 0 }) // 常驻，需手动关闭
 */
export const toast = {
  success: (message: ReactNode, options: ToastOptions | number = {}) => show('success', message, options),
  error: (message: ReactNode, options: ToastOptions | number = {}) =>
    show(
      'error',
      message instanceof Error ? message.message : message,
      options,
    ),
  info: (message: ReactNode, options: ToastOptions | number = {}) => show('info', message, options),
  warning: (message: ReactNode, options: ToastOptions | number = {}) => show('warning', message, options),
  /** 主动关闭某条（一般是 duration:0 的常驻提示） */
  dismiss,
  /** 清空当前所有提示（路由切换、退出登录时使用） */
  clear(): void {
    items = [];
    emit();
  },
};
