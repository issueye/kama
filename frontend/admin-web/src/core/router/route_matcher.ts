/**
 * 路由匹配与当前激活项定位
 */
import { flattenMenus, type MenuNode } from './menu_parser';

/**
 * 根据当前 pathname 匹配命中的菜单项（最长前缀匹配）
 */
export function findActiveMenu(nodes: MenuNode[], pathname: string): MenuNode | undefined {
  const candidates = flattenMenus(nodes).filter(
    (node) =>
      node.path &&
      node.path !== '/' &&
      (pathname === node.path || pathname.startsWith(`${node.path}/`)),
  );
  return candidates.sort((a, b) => b.path.length - a.path.length)[0];
}
