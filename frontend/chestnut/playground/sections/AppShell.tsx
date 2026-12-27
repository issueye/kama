import { useState } from 'react';
import { BrandLogo, Button, Icon, PageTabs, SideMenu, type PageTabMenu, type SideMenuItem } from 'chestnut';
import { Demo, Row } from './shared';

/** 造一个贴近真实后台的菜单树：3 个一级分组 + 2 个独立页 */
const ITEMS: SideMenuItem[] = [
  {
    id: 'catalog-dataset',
    label: '数据管理',
    icon: <Icon name="grid" />,
    children: [
      { id: 's1', label: '数据集', path: '/bi/dataset', icon: <Icon name="grid" /> },
      { id: 's2', label: '数据源', path: '/bi/source', icon: <Icon name="link" /> },
      { id: 's3', label: '数据集市', path: '/bi/market', icon: <Icon name="filter" /> },
    ],
  },
  {
    id: 'catalog-screen',
    label: '大屏管理',
    icon: <Icon name="dashboard" />,
    children: [
      { id: 's4', label: '大屏列表', path: '/bi/screen', icon: <Icon name="dashboard" /> },
      { id: 's5', label: '投放记录', path: '/bi/publish', icon: <Icon name="upload" /> },
      { id: 's6', label: '组件库', path: '/bi/widget', icon: <Icon name="grid" /> },
    ],
  },
  {
    id: 'catalog-system',
    label: '系统设置',
    icon: <Icon name="settings" />,
    children: [
      { id: 's7', label: '用户管理', path: '/bi/user', icon: <Icon name="users" /> },
      { id: 's8', label: '部门管理', path: '/bi/dept', icon: <Icon name="role" /> },
      { id: 's9', label: '权限管理', path: '/bi/perm', icon: <Icon name="permission" /> },
    ],
  },
  { id: 's10', label: '工作台', path: '/bi/home', icon: <Icon name="home" /> },
  { id: 's11', label: '审计日志', path: '/bi/audit', icon: <Icon name="clock" /> },
];

export function AppShell() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <>
      <Demo title="侧边栏 · 展开 / 折叠（§6.1：展开 212px、折叠 56px）">
        <p className="mb-4 text-13 leading-relaxed text-ink-2">
          折叠后二级页面并没有消失——把鼠标移到一级图标上（或点一下）会在右侧弹出浮层：
          分组弹出子菜单列表，叶子项只弹出名称。浮层走 portal 挂到 body，不会被
          <code className="mx-1 font-mono text-12">overflow-y-auto</code>
          的菜单列裁掉。
        </p>
        <Row>
          <Button variant={collapsed ? 'default' : 'primary'} size="sm" onClick={() => setCollapsed(false)}>
            展开态
          </Button>
          <Button variant={collapsed ? 'primary' : 'default'} size="sm" onClick={() => setCollapsed(true)}>
            折叠态
          </Button>
        </Row>
      </Demo>

      <Demo title="并排对照">
        <div className="flex h-[520px] gap-6">
          <div className="flex shrink-0 overflow-hidden rounded-lg border border-line">
            <SideMenu
              items={ITEMS}
              activePath="/bi/source"
              collapsed={false}
              brand={{ title: 'Chestnut 控制台', logo: <BrandLogo size={17} strokeWidth={2.4} /> }}
              version="v0.1.0"
              onToggleCollapsed={() => {}}
            />
            <div className="w-40 bg-canvas p-4 text-12 leading-relaxed text-ink-3">
              展开态 212px
              <br />
              当前项「数据源」带 2px 品牌条
            </div>
          </div>

          <div className="flex shrink-0 rounded-lg border border-line">
            <SideMenu
              items={ITEMS}
              activePath="/bi/source"
              collapsed
              brand={{ title: 'Chestnut 控制台', logo: <BrandLogo size={17} strokeWidth={2.4} /> }}
              version="v0.1.0"
              onToggleCollapsed={() => {}}
            />
            <div className="w-40 bg-canvas p-4 text-12 leading-relaxed text-ink-3">
              折叠态 56px
              <br />
              品牌条上移到「数据管理」分组
            </div>
          </div>
        </div>
      </Demo>

      <Demo title="可交互（点按钮切换折叠）">
        <div className="flex h-[520px] overflow-hidden rounded-lg border border-line">
          <SideMenu
            items={ITEMS}
            activePath="/bi/widget"
            collapsed={collapsed}
            brand={{ title: 'Chestnut 控制台', logo: <BrandLogo size={17} strokeWidth={2.4} /> }}
            version="v0.1.0"
            onToggleCollapsed={() => setCollapsed((value) => !value)}
          />
          <div className="flex-1 bg-canvas p-5 text-13 leading-relaxed text-ink-2">
            当前路由 <code className="font-mono text-12 text-ink">/bi/widget</code>
            ：展开态自动展开「大屏管理」并高亮「组件库」；折叠态则由「大屏管理」图标点亮。
          </div>
        </div>
      </Demo>

      <PageTabsDemo />
    </>
  );
}

/** 标签栏演示用的菜单：只保留标签栏需要的三样（路径 / 文案 / 图标标识名） */
const TAB_MENUS: PageTabMenu[] = [
  { path: '/bi/home', label: '工作台', icon: 'home' },
  {
    path: '/bi/dataset',
    label: '数据集',
    icon: 'grid',
    // 子路径用于演示「详情页按最长前缀命中父菜单」——12 与 34 都命中「数据集」
    children: [{ path: '/bi/dataset/12', label: '数据集详情', icon: 'grid' }],
  },
  { path: '/bi/screen', label: '大屏列表', icon: 'dashboard' },
  { path: '/bi/source', label: '数据源', icon: 'link' },
  { path: '/bi/user', label: '用户管理', icon: 'users' },
  { path: '/bi/audit', label: '审计日志', icon: 'clock' },
];

/**
 * 标签栏是可交互的（页签随点击增长），单独放一个演示块，
 * 用局部 state 模拟宿主的「当前路径 + 路由跳转」。
 */
function PageTabsDemo() {
  const [pathname, setPathname] = useState('/bi/home');
  const [search, setSearch] = useState('');

  return (
    <Demo title="页面标签栏 · PageTabs（§9.18：首页常驻、最长前缀匹配、关闭其他/全部、窄屏收宽）">
      <div className="space-y-4">
        <div className="overflow-hidden rounded-lg border border-line">
          <PageTabs
            menus={TAB_MENUS}
            pathname={pathname}
            search={search}
            ownerId="demo"
            onNavigate={(to) => {
              // 宿主拿到的是拼好 query 的完整地址，这里拆开存两份以模拟真实路由
              const [path, query = ''] = to.split('?');
              setPathname(path ?? '/bi/home');
              setSearch(query ? `?${query}` : '');
            }}
          />
          <div className="bg-canvas px-4 py-8 text-center text-13 text-ink-2">
            当前路径{' '}
            <code className="font-mono text-12 text-ink">
              {pathname}
              {search}
            </code>
          </div>
        </div>

        <Row>
          {TAB_MENUS.slice(0, 5).map((item) => (
            <Button
              key={item.path}
              size="sm"
              variant={pathname === item.path ? 'primary' : 'default'}
              icon={item.icon}
              onClick={() => setPathname(item.path)}
            >
              {item.label}
            </Button>
          ))}
          <Button size="sm" variant="default" onClick={() => setSearch('?keyword=季度')}>
            给当前页加一段 query
          </Button>
        </Row>

        <p className="text-13 leading-relaxed text-ink-2">
          点上方按钮模拟进页面：每进一个菜单页就多一张页签，首页「工作台」常驻且没有关闭键。
          给当前页加一段 query 后切走再切回，地址里仍是{' '}
          <code className="font-mono text-12">?keyword=季度</code>
          ——每张页签各自记住了自己最后一次的 query。页签多于一张时右侧出现「标签操作」下拉。
          <br />
          关闭激活页签时会先落到右邻（关末项则回退左邻）；若宿主传了
          <code className="mx-1 font-mono text-12">confirmLeave</code>
          ，脏页会先弹确认再删标签——顺序不能反，否则用户点「留下」时标签已经没了。
          窄屏（≤768px）下页签宽度收到 108px，同一屏能看到更多已打开的页面。
        </p>
      </div>
    </Demo>
  );
}
