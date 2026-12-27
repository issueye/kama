/**
 * 侧边栏：后端权限树驱动、折叠态持久化、内边距自适应
 */
import { useMemo } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { SideMenu, type SideMenuItem } from 'chestnut';
import { useAuthStore } from '@/core/auth';
import { findActiveMenu } from '@/core/router/route_matcher';
import { toMenuNodes, type MenuNode } from '@/core/router/menu_parser';

export interface SidebarProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  version?: string;
}

export function Sidebar({ collapsed, onToggleCollapsed, version = 'v1.0.0' }: SidebarProps) {
  const menus = useAuthStore((state) => state.menus);
  const location = useLocation();

  const nodes = useMemo(() => toMenuNodes(menus), [menus]);

  const items = useMemo<SideMenuItem[]>(() => {
    const flatten = (list: MenuNode[]): SideMenuItem[] =>
      list.map((node) => ({
        id: node.id,
        label: node.label,
        icon: node.icon,
        path: node.path,
        children: node.children.length > 0 ? flatten(node.children) : undefined,
      }));
    return flatten(nodes);
  }, [nodes]);

  const activePath = useMemo(
    () => findActiveMenu(nodes, location.pathname)?.path ?? location.pathname,
    [nodes, location.pathname],
  );

  return (
    <SideMenu
      items={items}
      activePath={activePath}
      collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed}
      version={version}
      linkAs={NavLink}
    />
  );
}
