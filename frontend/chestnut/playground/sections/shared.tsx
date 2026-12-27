import type { ReactNode } from 'react';

/** 演示块：一个带标题的卡片示例 */
export function Demo({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <h2 className="mb-3 text-13 font-semibold text-ink-2">{title}</h2>
      <div className="rounded-lg border border-line bg-surface p-5">{children}</div>
    </section>
  );
}

/** 行内演示排布 */
export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-wrap items-center gap-3 ${className ?? ''}`}>{children}</div>;
}
