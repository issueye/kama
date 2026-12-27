/**
 * 权限清单视图：展示系统全部权限节点（只读），层级目录 → 菜单 → 操作按钮
 */
import { useEffect, useState, type ReactNode } from 'react';
import { ErrorState, PageContainer, Spinner, Tag } from 'chestnut';
import { getPermissionTree } from '@/api/admin';
import type { PermissionNode } from '@/types/rbac';

const TYPE_LABEL: Record<PermissionNode['type'], string> = {
  catalog: '目录',
  menu: '菜单',
  action: '操作',
};

function TypeTag({ type }: { type: PermissionNode['type'] }): ReactNode {
  const tone = type === 'catalog' ? 'brand' : type === 'menu' ? 'info' : 'neutral';
  return <Tag tone={tone} size="sm">{TYPE_LABEL[type]}</Tag>;
}

function TreeNode({ node, depth }: { node: PermissionNode; depth: number }): ReactNode {
  return (
    <div>
      <div
        className="flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-hover"
        style={{ marginLeft: depth * 20 }}
      >
        <span className="flex min-w-0 items-center gap-2 text-13">
          <TypeTag type={node.type} />
          <span className="text-ink">{node.name}</span>
          {node.route ? (
            <code className="rounded bg-canvas px-1.5 py-px text-xs text-ink-3">{node.route}</code>
          ) : null}
        </span>
        <code className="shrink-0 rounded bg-canvas px-1.5 py-px text-xs text-ink-3">{node.code}</code>
      </div>
      {node.children && node.children.length > 0 ? (
        <div className="flex flex-col">
          {node.children.map((child) => (
            <TreeNode key={child.id} node={child} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PermissionPage(): ReactNode {
  const [tree, setTree] = useState<PermissionNode[] | null>(null);
  const [error, setError] = useState('');

  const load = (): void => {
    getPermissionTree()
      .then((resp) => setTree(resp.tree))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  if (error && !tree) return <ErrorState description={error} onRetry={load} />;
  if (!tree) {
    return (
      <div className="flex justify-center py-24">
        <Spinner size={22} label="加载权限" />
      </div>
    );
  }

  return (
    <PageContainer
      title="权限清单"
      description="系统全部权限节点（只读），由各业务系统及 RBAC 种子自动注入"
      icon="tree"
      bodyClassName="gap-4"
    >
      <div className="rounded-lg border border-line bg-surface p-4">
        {tree.length === 0 ? (
          <p className="py-8 text-center text-xs text-ink-3">暂无权限数据</p>
        ) : (
          <div className="flex flex-col gap-1">
            {tree.map((node) => (
              <TreeNode key={node.id} node={node} depth={0} />
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}

export default PermissionPage;
