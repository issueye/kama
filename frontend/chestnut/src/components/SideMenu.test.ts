import { describe, expect, it } from 'vitest';
import {
  SideMenu,
  collectActiveGroupIds,
  isPathActive,
  primaryActiveGroupId,
  type SideMenuItem,
} from './SideMenu';

describe('SideMenu', () => {
  it('导出应为函数组件', () => {
    expect(typeof SideMenu).toBe('function');
  });

  describe('isPathActive', () => {
    it('完全相等时命中', () => {
      expect(isPathActive('/bi/screen', '/bi/screen')).toBe(true);
    });

    it('activePath 落在子路径时命中父菜单（详情页高亮列表项）', () => {
      expect(isPathActive('/bi/dataset', '/bi/dataset/12/edit')).toBe(true);
      expect(isPathActive('/licenses', '/licenses/abc')).toBe(true);
    });

    it('同名前缀不算命中（/bi/dataset 不该被 /bi/datasets 点亮）', () => {
      expect(isPathActive('/bi/dataset', '/bi/datasets')).toBe(false);
    });

    it('根路径只认同等，避免吞掉一切', () => {
      expect(isPathActive('/', '/')).toBe(true);
      expect(isPathActive('/', '/bi/screen')).toBe(false);
    });

    it('空值一律不命中', () => {
      expect(isPathActive(undefined, '/bi')).toBe(false);
      expect(isPathActive('/bi', undefined)).toBe(false);
      expect(isPathActive('', '/bi')).toBe(false);
    });
  });

  describe('primaryActiveGroupId', () => {
    const items: SideMenuItem[] = [
      { id: 'workbench', label: '工作台', path: '/' },
      {
        id: 'operations',
        label: '运维管理',
        children: [{ id: 'services', label: '服务管理', path: '/services' }],
      },
      {
        id: 'system',
        label: '系统管理',
        children: [{ id: 'users', label: '用户管理', path: '/users' }],
      },
    ];

    it('返回当前页所属的一级目录', () => {
      expect(primaryActiveGroupId(items, '/services/3')).toBe('operations');
    });

    it('当前页不在目录时没有默认展开项', () => {
      expect(primaryActiveGroupId(items, '/')).toBeNull();
    });
  });

  describe('collectActiveGroupIds', () => {
    const items: SideMenuItem[] = [
      {
        id: 'catalog-a',
        label: '数据',
        children: [
          { id: 'leaf-1', label: '数据集', path: '/bi/dataset' },
          { id: 'leaf-2', label: '数据源', path: '/bi/source' },
        ],
      },
      {
        id: 'catalog-b',
        label: '大屏',
        children: [
          {
            id: 'nested',
            label: '分组',
            children: [{ id: 'leaf-3', label: '大屏列表', path: '/bi/screen' }],
          },
        ],
      },
      { id: 'leaf-4', label: '独立项', path: '/bi/alone' },
    ];

    it('返回持有当前页的一级分组', () => {
      const ids = collectActiveGroupIds(items, '/bi/source');
      expect(ids.has('catalog-a')).toBe(true);
      expect(ids.has('catalog-b')).toBe(false);
    });

    it('逐级上溯，多级分组的中间层也要收进来', () => {
      const ids = collectActiveGroupIds(items, '/bi/screen');
      expect(ids.has('catalog-b')).toBe(true);
      expect(ids.has('nested')).toBe(true);
    });

    it('详情页同样点亮所在分组', () => {
      const ids = collectActiveGroupIds(items, '/bi/dataset/12/edit');
      expect(ids.has('catalog-a')).toBe(true);
    });

    it('无可命中项时返回空集合（无 path 的分组不参与）', () => {
      expect(collectActiveGroupIds(items, '/nope').size).toBe(0);
      expect(collectActiveGroupIds(items, undefined).size).toBe(0);
    });
  });
});
