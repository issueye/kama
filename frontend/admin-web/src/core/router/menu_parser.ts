/**
 * 后端三级权限树到前端导航模型转换流水线（RBAC Tree Pipeline）
 */
import { createElement, type ReactNode } from 'react';
import { Icon } from 'chestnut';
import type { PermissionNode } from '@/types/rbac';

export interface MenuNode {
  id: number;
  label: string;
  code: string;
  type: 'catalog' | 'menu';
  path: string;
  icon: ReactNode;
  iconName: string;
  children: MenuNode[];
}

const MENU_ICON_SIZE = 16;

function resolveIcon(name: string, type: PermissionNode['type']): ReactNode {
  const fallback = type === 'catalog' ? 'folder' : 'menu';
  return createElement(Icon, { name: name || fallback, size: MENU_ICON_SIZE });
}

const bySort = (a: PermissionNode, b: PermissionNode): number =>
  a.sort - b.sort || a.code.localeCompare(b.code);

/**
 * 把后端权限树转成前端侧栏与导航模型。
 *
 * 过滤规则：
 *  1. action 按钮与禁用节点不进入侧栏；
 *  2. **没有任何可导航后代的 catalog 一并丢弃** —— 这类节点只是权限树的容器
 *     （如 ops 的 `tool:host`「本机信息」：它是 `tool:host:list` 的父节点，
 *     而 action 的父级不允许是 action，故只能挂成 catalog）。渲染到侧栏就是一个
 *     点不开的空分组，用户只会觉得"点了没反应"。权限树本身（权限管理页）不受影响。
 */
export function toMenuNodes(nodes: PermissionNode[] | undefined | null): MenuNode[] {
  if (!nodes?.length) return [];
  return [...nodes]
    .filter((node) => node.type !== 'action' && node.status === 1)
    .sort(bySort)
    .map<MenuNode>((node) => {
      const children = toMenuNodes(node.children);
      return {
        id: node.id,
        label: node.name,
        code: node.code,
        type: node.type === 'catalog' ? 'catalog' : 'menu',
        path: node.route,
        icon: resolveIcon(node.icon, node.type),
        iconName: node.icon,
        children,
      };
    })
    .filter((node) => !(node.type === 'catalog' && node.children.length === 0));
}

/**
 * 扁平化菜单树，供路径匹配与面包屑反查
 */
export function flattenMenus(nodes: MenuNode[]): MenuNode[] {
  return nodes.flatMap((node) => [node, ...flattenMenus(node.children)]);
}

/**
 * 查找首个可落地的有效菜单页面路径
 */
export function firstMenuPath(nodes: MenuNode[]): string {
  // 递归内层用空串表示「无可落地页」，只有顶层兜底 /dashboard；
  // 旧实现内层也回 /dashboard，导致首个叶子节点恒被误判为已找到。
  const find = (list: MenuNode[]): string => {
    for (const node of list) {
      const child = find(node.children);
      if (child) return child;
      if (node.type === 'menu' && node.path) return node.path;
    }
    return '';
  };
  return find(nodes) || '/dashboard';
}
