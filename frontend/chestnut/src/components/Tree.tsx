import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Checkbox } from './Checkbox';
import { useLocaleText } from '../locale';

/**
 * 树节点。与 PermissionNode（DOC-04 §2.3）结构兼容：
 * 调用方用 `{ id, label, children }` 自行映射，Tree 不认识业务字段。
 */
export interface TreeNodeData {
  id: string | number;
  label: ReactNode;
  /** 节点副标题（如权限编码 system:user:create） */
  extra?: ReactNode;
  icon?: string;
  disabled?: boolean;
  children?: TreeNodeData[];
}

export interface TreeProps {
  nodes: TreeNodeData[];
  /** 受控勾选集合（角色授权页提交的就是这个集合的 number 版本） */
  checkedIds?: Array<string | number>;
  onCheckedChange?: (ids: Array<string | number>) => void;
  /** 勾选联动：parent 勾选时级联子孙（授权树建议 true） */
  checkable?: boolean;
  /** 点击节点标签（图层面板、权限维护的选中行） */
  onSelect?: (node: TreeNodeData) => void;
  selectedId?: string | number;
  /** 初始展开全部；受控展开由 defaultExpandedAll 承担即可 */
  defaultExpandedAll?: boolean;
  /** 单展开（手风琴） */
  className?: string;
  emptyText?: ReactNode;
}

const childIdsOf = (node: TreeNodeData): Array<string | number> => {
  const ids: Array<string | number> = [];
  const walk = (current: TreeNodeData): void => {
    for (const child of current.children ?? []) {
      ids.push(child.id);
      walk(child);
    }
  };
  walk(node);
  return ids;
};

const allIds = (nodes: TreeNodeData[]): Array<string | number> => nodes.flatMap((n) => [n.id, ...childIdsOf(n)]);

/** 由子孙勾选情况推导父节点三态：true=全选，mixed=部分，false=未选 */
function parentState(node: TreeNodeData, checked: Set<string | number>): 'on' | 'mixed' | 'off' {
  const descendants = childIdsOf(node);
  if (descendants.length === 0) return checked.has(node.id) ? 'on' : 'off';
  const onCount = descendants.filter((id) => checked.has(id)).length;
  if (onCount === 0) return checked.has(node.id) ? 'on' : 'off';
  return onCount === descendants.length ? 'on' : 'mixed';
}

/**
 * 递归树：权限树维护（§3.4）与角色授权抽屉（§3.3）共用。
 * 只维护展开/勾选两件事，数据形状由调用方映射，保证与后端结构解耦。
 */
export function Tree({
  nodes,
  checkedIds,
  onCheckedChange,
  checkable = true,
  onSelect,
  selectedId,
  defaultExpandedAll = true,
  className,
  emptyText,
}: TreeProps) {
  const t = useLocaleText();
  const initialExpanded = useMemo(() => new Set(defaultExpandedAll ? allIds(nodes) : []), [defaultExpandedAll, nodes]);
  const [expanded, setExpanded] = useState<Set<string | number>>(initialExpanded);
  const checked = useMemo(() => new Set(checkedIds ?? []), [checkedIds]);

  // useState 初始化器只在首帧执行：数据异步装载（首帧空 → 到达后）会让整棵树保持折叠。
  // 这里只对「空 → 非空」这一次过渡补全展开，之后的 nodes 变化不再干预，避免清掉用户手动折叠的状态。
  const wasEmptyRef = useRef(nodes.length === 0);
  useEffect(() => {
    if (!defaultExpandedAll || !wasEmptyRef.current) return;
    if (nodes.length > 0) {
      wasEmptyRef.current = false;
      setExpanded(new Set(allIds(nodes)));
    }
  }, [nodes, defaultExpandedAll]);

  const toggleExpand = (id: string | number): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCheck = useCallback(
    (node: TreeNodeData, nextChecked: boolean): void => {
      if (!onCheckedChange) return;
      const affected = new Set<string | number>([node.id, ...childIdsOf(node)]);
      const next = new Set(checked);
      for (const id of affected) {
        if (nextChecked) next.add(id);
        else next.delete(id);
      }
      // 父节点子孙全选时把父也勾上，提交给 PUT /roles/{id}/permissions 的集合才是完整的
      onCheckedChange([...next]);
    },
    [checked, onCheckedChange],
  );

  if (nodes.length === 0) {
    return <p className="px-2 py-6 text-center text-xs text-ink-3">{emptyText ?? t('tree.empty')}</p>;
  }

  const renderNode = (node: TreeNodeData, depth: number): ReactNode => {
    const hasChildren = Boolean(node.children?.length);
    const isOpen = expanded.has(node.id);
    const state = checkable ? parentState(node, checked) : 'off';
    const selected = selectedId !== undefined && selectedId === node.id;

    return (
      <li key={String(node.id)}>
        <div
          className={cn(
            'group flex items-center gap-1 rounded px-1 py-1 transition-colors',
            selected ? 'bg-brand-subtle' : 'hover:bg-canvas',
          )}
          style={{ paddingLeft: depth * 16 + 4 }}
        >
          {hasChildren ? (
            <button
              type="button"
              aria-label={isOpen ? t('tree.collapse') : t('tree.expand')}
              aria-expanded={isOpen}
              onClick={() => toggleExpand(node.id)}
              className="flex size-5 shrink-0 items-center justify-center rounded text-ink-3 transition-colors hover:bg-line/60 hover:text-ink"
            >
              <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} size={12} strokeWidth={2.2} />
            </button>
          ) : (
            <span className="size-5 shrink-0" />
          )}

          {checkable ? (
            <Checkbox
              checked={state === 'on'}
              indeterminate={state === 'mixed'}
              disabled={node.disabled}
              onChange={(value) => toggleCheck(node, value)}
            />
          ) : null}

          <button
            type="button"
            onClick={() => onSelect?.(node)}
            className={cn(
              'flex min-w-0 flex-1 items-center gap-1.5 px-1 py-0.5 text-left text-13',
              onSelect ? 'cursor-pointer' : 'cursor-default',
              selected ? 'font-medium text-ink-brand' : 'text-ink',
            )}
          >
            {node.icon ? <Icon name={node.icon} size={14} className="shrink-0 text-ink-3" /> : null}
            <span className="truncate">{node.label}</span>
            {node.extra ? <span className="shrink-0 truncate font-mono text-11 text-ink-3">{node.extra}</span> : null}
          </button>
        </div>

        {hasChildren && isOpen ? (
          <ul>
            {node.children?.map((child) => renderNode(child, depth + 1))}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <ul className={cn('flex flex-col text-13', className)} role="tree">
      {nodes.map((node) => renderNode(node, 0))}
    </ul>
  );
}
