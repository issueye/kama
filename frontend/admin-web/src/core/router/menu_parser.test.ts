import { describe, expect, it } from 'vitest';
import type { PermissionNode } from '@/types/rbac';
import { firstMenuPath, flattenMenus, toMenuNodes } from './menu_parser';
import { findActiveMenu } from './route_matcher';

const node = (p: Partial<PermissionNode>): PermissionNode => ({
  id: 1, parentId: 0, name: 'n', code: 'c', type: 'menu', route: '/x', icon: '', sort: 0, status: 1, ...p,
});

describe('toMenuNodes', () => {
  it('过滤 action/禁用/空 catalog，按 sort 排序', () => {
    const menus = toMenuNodes([
      node({ id: 2, code: 'b', route: '/b', sort: 2 }),
      node({ id: 1, code: 'a', route: '/a', sort: 1 }),
      node({ id: 3, code: 'act', type: 'action', route: '' }),
      node({ id: 4, code: 'off', route: '/off', status: 0 }),
      node({ id: 5, code: 'empty-cat', type: 'catalog', route: '', children: [node({ type: 'action' })] }),
      node({ id: 6, code: 'cat', type: 'catalog', route: '', sort: 3, children: [node({ id: 7, code: 'child', route: '/cat/child' })] }),
    ]);
    expect(flattenMenus(menus).map((m) => m.code)).toEqual(['a', 'b', 'cat', 'child']);
    expect(firstMenuPath(menus)).toBe('/a');
    expect(firstMenuPath([])).toBe('/dashboard');
  });
  it('findActiveMenu 最长前缀', () => {
    const menus = toMenuNodes([
      node({ code: 'screens', route: '/screens' }),
      node({ code: 'screen-edit', route: '/screens/edit' }),
    ]);
    expect(findActiveMenu(menus, '/screens/edit/9')?.code).toBe('screen-edit');
    expect(findActiveMenu(menus, '/screens')?.code).toBe('screens');
    expect(findActiveMenu(menus, '/other')).toBeUndefined();
  });
});
