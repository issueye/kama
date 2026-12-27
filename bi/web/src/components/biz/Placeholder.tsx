import type { ReactNode } from 'react';
import { PageHeader, Icon, cn } from 'chestnut';

export interface PlaceholderProps {
  title: string;
  /** 归属任务号（DOC-03 §9 的 F05/F06/F07），让读代码的人知道该等谁 */
  owner?: string;
  description?: ReactNode;
  className?: string;
  children?: ReactNode;
}

/**
 * 未实现页面的占位体。
 *
 * 存在的唯一理由：路由表、布局与懒加载边界需要在功能开发之前冻结（DOC-03 §3.1），
 * 因此每条业务路由都必须有一个可编译的默认导出。占位页不参与最终交付，
 * 对应任务实现时**整体替换本文件内容**，不要保留这里的样式。
 */
export function Placeholder({ title, owner, description, className, children }: PlaceholderProps) {
  return (
    <div className={cn('flex min-h-full flex-col gap-4', className)}>
      <PageHeader title={title} description={description} icon="grid" />
      <section className="admin-card flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-full bg-canvas text-ink-3">
          <Icon name="settings" size={22} />
        </span>
        <p className="text-13 text-ink-2">
          该页面骨架已就绪（路由、权限、接口层均已可用），功能由后续任务实现
          {owner ? <span className="ml-1 rounded bg-canvas px-1.5 py-0.5 text-xs text-ink-3">{owner}</span> : null}。
        </p>
        {children}
      </section>
    </div>
  );
}
