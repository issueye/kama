/**
 * 页面标签栏（PageTabs）：展示本次会话已打开的页面，支持切换、右键菜单与快捷关闭
 */
import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PageTabs as ChestnutPageTabs, type PageTabMenu } from 'chestnut';
import { useAuthStore } from '@/core/auth';
import { firstMenuPath, toMenuNodes, type MenuNode } from '@/core/router/menu_parser';

const DEFAULT_EXTRA_MENUS: PageTabMenu[] = [
  { path: '/profile', label: '个人中心', icon: 'user' },
  { path: '/system/setting', label: '系统设置', icon: 'settings' },
];

export interface PageTabsProps {
  extraMenus?: PageTabMenu[];
  className?: string;
  /** 脏页离开确认（宿主注入）：关闭激活标签/关闭全部/关闭其他离开当前页前先确认 */
  confirmLeave?: (proceed: () => void) => void;
}

export function PageTabs({ extraMenus = DEFAULT_EXTRA_MENUS, className = 'px-5', confirmLeave }: PageTabsProps) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  const menus = useAuthStore((state) => state.menus);
  const userId = useAuthStore((state) => state.user?.id);

  const nodes = useMemo(() => toMenuNodes(menus), [menus]);
  const homeKey = useMemo(() => firstMenuPath(nodes), [nodes]);

  const items = useMemo<PageTabMenu[]>(() => {
    const convert = (list: MenuNode[]): PageTabMenu[] =>
      list.map((node) => ({
        path: node.path,
        label: node.label,
        icon: node.iconName || undefined,
        children: node.children.length > 0 ? convert(node.children) : undefined,
      }));
    return [...convert(nodes), ...extraMenus];
  }, [nodes, extraMenus]);

  return (
    <ChestnutPageTabs
      menus={items}
      pathname={pathname}
      search={search}
      homeKey={homeKey}
      ownerId={userId}
      onNavigate={(to) => navigate(to)}
      confirmLeave={confirmLeave}
      contextMenu
      className={className}
    />
  );
}
