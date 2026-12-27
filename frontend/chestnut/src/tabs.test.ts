import { describe, expect, it } from 'vitest';
import {
  clearTabs,
  findActiveTabMenu,
  firstTabMenuPath,
  flattenTabMenus,
  getTabEntries,
  openTab,
  removeTab,
  resolveTabItems,
  retainTabs,
  retitleTab,
  syncTabOwner,
  tabTarget,
  upsertTab,
  type PageTabMenu,
  type TabEntry,
} from './tabs';

const tabs = (...keys: string[]): TabEntry[] => keys.map((key) => ({ key }));

/** 造一个菜单节点：只关心标签栏用到的字段（path / label / icon） */
const menu = (path: string, label: string, icon = ''): PageTabMenu => ({ path, label, icon });

const MENUS: PageTabMenu[] = [
  menu('/dashboard', '首页', 'home'),
  {
    path: '/bi',
    label: '大屏管理',
    icon: 'dashboard',
    children: [menu('/bi/dataset', '数据集管理', 'dataset')],
  },
];

describe('upsertTab', () => {
  it('追加新标签', () => {
    expect(upsertTab(tabs('/a'), '/b')).toEqual([{ key: '/a' }, { key: '/b' }]);
  });

  it('已存在时保持原数组引用（避免无谓重渲染）', () => {
    const source = tabs('/a', '/b');
    expect(upsertTab(source, '/a')).toBe(source);
  });

  it('新标签带上 query', () => {
    expect(upsertTab([], '/bi/dataset', '?keyword=a&page=2')).toEqual([
      { key: '/bi/dataset', search: '?keyword=a&page=2' },
    ]);
  });

  it('空 query 不落字段（裸路径就是裸路径）', () => {
    expect(upsertTab([], '/a', '')).toEqual([{ key: '/a' }]);
    expect(upsertTab([], '/a', '?')).toEqual([{ key: '/a' }]);
  });

  it('已存在且 query 变化时只替换该项', () => {
    const source: TabEntry[] = [{ key: '/a' }, { key: '/b', search: '?page=2' }];
    const next = upsertTab(source, '/b', '?page=3');
    expect(next).toEqual([{ key: '/a' }, { key: '/b', search: '?page=3' }]);
    expect(next).not.toBe(source);
  });

  it('已存在且 query 未变时保持原数组引用（筛选每次提交都会调用它）', () => {
    const source: TabEntry[] = [{ key: '/b', search: '?page=2' }];
    expect(upsertTab(source, '/b', '?page=2')).toBe(source);
  });

  it('query 清空时移除该字段', () => {
    expect(upsertTab([{ key: '/b', search: '?page=2' }], '/b', '')).toEqual([{ key: '/b' }]);
  });
});

describe('tabTarget', () => {
  it('切回标签时带上该页记住的 query', () => {
    expect(
      tabTarget([{ key: '/a' }, { key: '/bi/dataset', search: '?keyword=a&page=2' }], '/bi/dataset'),
    ).toBe('/bi/dataset?keyword=a&page=2');
  });

  it('没记住 query（或标签不存在）时就是裸路径', () => {
    expect(tabTarget([{ key: '/a' }], '/a')).toBe('/a');
    expect(tabTarget([], '/a')).toBe('/a');
  });

  it('search 少写前导 ? 时补上（容错，不抛错）', () => {
    expect(tabTarget([{ key: '/b', search: 'page=2' }], '/b')).toBe('/b?page=2');
  });
});

describe('removeTab', () => {
  it('移除命中项并保持顺序', () => {
    expect(removeTab(tabs('/a', '/b', '/c'), '/b')).toEqual([{ key: '/a' }, { key: '/c' }]);
  });

  it('未命中时保持原数组引用', () => {
    const source = tabs('/a');
    expect(removeTab(source, '/zzz')).toBe(source);
  });
});

describe('retitleTab', () => {
  it('替换标题且不影响其他项', () => {
    expect(retitleTab(tabs('/a', '/b'), '/b', '编辑数据集「销售」')).toEqual([
      { key: '/a' },
      { key: '/b', title: '编辑数据集「销售」' },
    ]);
  });

  it('标题未变化时保持原数组引用', () => {
    const source: TabEntry[] = [{ key: '/a', title: 'X' }];
    expect(retitleTab(source, '/a', 'X')).toBe(source);
  });

  it('标签不存在时保持原数组引用', () => {
    const source = tabs('/a');
    expect(retitleTab(source, '/gone', 'X')).toBe(source);
  });

  it('改标题不会清掉已记住的 query', () => {
    expect(retitleTab([{ key: '/b', search: '?page=2' }], '/b', '编辑数据集「销售」')).toEqual([
      { key: '/b', search: '?page=2', title: '编辑数据集「销售」' },
    ]);
  });
});

describe('retainTabs', () => {
  it('只保留给定 key 并保持原顺序', () => {
    expect(retainTabs(tabs('/a', '/b', '/c'), ['/c', '/a'])).toEqual([{ key: '/a' }, { key: '/c' }]);
  });

  it('保留项与现有集合一致时保持原数组引用', () => {
    const source = tabs('/a', '/b');
    expect(retainTabs(source, ['/a', '/b'])).toBe(source);
  });
});

describe('flattenTabMenus', () => {
  it('把多级菜单摊平为一维（父在子前）', () => {
    expect(flattenTabMenus(MENUS).map((item) => item.path)).toEqual([
      '/dashboard',
      '/bi',
      '/bi/dataset',
    ]);
  });

  it('叶子节点的 children 缺省也不报错', () => {
    expect(flattenTabMenus([menu('/a', 'A')]).map((item) => item.path)).toEqual(['/a']);
  });
});

describe('findActiveTabMenu', () => {
  it('精确命中', () => {
    expect(findActiveTabMenu(MENUS, '/bi/dataset')?.label).toBe('数据集管理');
  });

  it('详情路径按最长前缀命中父菜单', () => {
    expect(findActiveTabMenu(MENUS, '/bi/dataset/12')?.label).toBe('数据集管理');
  });

  it('父子都能前缀命中时取更长的那个（避免被 /bi 抢走）', () => {
    expect(findActiveTabMenu(MENUS, '/bi/dataset/12')?.path).toBe('/bi/dataset');
  });

  it('未命中返回 undefined', () => {
    expect(findActiveTabMenu(MENUS, '/403')).toBeUndefined();
    expect(findActiveTabMenu([], '/bi/dataset')).toBeUndefined();
  });

  it('只前缀匹配到分段边界（/bi2 不该命中 /bi）', () => {
    expect(findActiveTabMenu(MENUS, '/bi2')).toBeUndefined();
  });

  it('根路径精确命中（当菜单登记了 / 时）', () => {
    const menusWithRoot = [menu('/', '工作台', 'home'), ...MENUS];
    expect(findActiveTabMenu(menusWithRoot, '/')?.label).toBe('工作台');
    expect(findActiveTabMenu(menusWithRoot, '/bi/dataset')?.label).toBe('数据集管理');
    expect(findActiveTabMenu(menusWithRoot, '/unknown')).toBeUndefined();
  });
});

describe('syncTabOwner', () => {
  it('从 undefined 初始化到账号 ID 时不清空标签', () => {
    clearTabs();
    openTab('/dashboard');
    syncTabOwner(1);
    expect(getTabEntries()).toEqual([{ key: '/dashboard' }]);
  });

  it('切换到不同账号时清空标签', () => {
    syncTabOwner(1);
    openTab('/dashboard');
    syncTabOwner(2);
    expect(getTabEntries()).toEqual([]);
  });

  it('相同账号不变时不触发清空', () => {
    syncTabOwner(2);
    openTab('/dashboard');
    syncTabOwner(2);
    expect(getTabEntries()).toEqual([{ key: '/dashboard' }]);
  });
});

describe('firstTabMenuPath', () => {
  it('取第一个有路径的节点（深度优先，子节点优先于父节点）', () => {
    expect(firstTabMenuPath(MENUS)).toBe('/dashboard');
  });

  it('跳过无路径的目录节点，落到其子节点', () => {
    expect(firstTabMenuPath([{ path: '', label: '目录', children: [menu('/a', 'A')] }])).toBe('/a');
  });

  it('菜单为空时返回空串（宿主据此不渲染首页标签）', () => {
    expect(firstTabMenuPath([])).toBe('');
  });
});

describe('resolveTabItems', () => {
  it('菜单页取菜单名与图标标识名', () => {
    expect(resolveTabItems(tabs('/bi/dataset'), MENUS, '/dashboard')).toEqual([
      { key: '/bi/dataset', label: '数据集管理', icon: 'dataset', closable: true },
    ]);
  });

  it('页面自发布标题优先于菜单名（详情页与列表页才能区分）', () => {
    const items = resolveTabItems(
      [{ key: '/bi/dataset/12', title: '编辑数据集「销售」' }],
      MENUS,
      '/dashboard',
    );
    expect(items).toEqual([
      { key: '/bi/dataset/12', label: '编辑数据集「销售」', icon: 'dataset', closable: true },
    ]);
  });

  it('详情路径按最长前缀命中父菜单', () => {
    const items = resolveTabItems(tabs('/bi/dataset/12'), MENUS, '/dashboard');
    expect(items.map((item) => item.label)).toEqual(['数据集管理']);
  });

  it('首页标签不可关闭', () => {
    const items = resolveTabItems(tabs('/dashboard', '/bi/dataset'), MENUS, '/dashboard');
    expect(items.map((item) => item.closable)).toEqual([false, true]);
  });

  it('命中不到菜单时回退为路径本身且不带图标', () => {
    expect(resolveTabItems(tabs('/unknown'), MENUS, '/dashboard')).toEqual([
      { key: '/unknown', label: '/unknown', icon: undefined, closable: true },
    ]);
  });

  it('菜单未设置图标时不产出空串图标名', () => {
    const items = resolveTabItems(tabs('/bi/dataset'), [menu('/bi/dataset', '数据集管理')], '/dashboard');
    expect(items.map((item) => item.icon)).toEqual([undefined]);
  });
});
