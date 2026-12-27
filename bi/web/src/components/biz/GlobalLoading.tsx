/** 启动期 / 拉取资料期 / 懒加载路由的统一全屏占位。 */
import type { ReactNode } from 'react';
import { Spinner } from 'chestnut';

export function GlobalLoading({ label = '正在载入工作台…' }: { label?: string }): ReactNode {
  return (
    <div className="flex h-full min-h-[60vh] w-full items-center justify-center bg-canvas">
      <div className="flex items-center gap-2.5 text-sm text-ink-3">
        <Spinner size={18} className="text-ink-brand" />
        {label}
      </div>
    </div>
  );
}
