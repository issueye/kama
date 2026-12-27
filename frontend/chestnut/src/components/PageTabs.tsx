/**
 * 页面标签栏（DOC-05 §9.18）：展示本次会话已打开的菜单页面，支持切换与关闭。
 *
 * 与面包屑的分工：面包屑说明"我在哪"（层级），标签栏说明"我开过哪些"（集合）。
 *
 * 收编自 `bi/web/src/layouts/PageTabs.tsx`。宿主只保留「菜单从哪来、文案怎么取词、脏页怎么确认」，
 * 其余（标签集合、首页常驻、最长前缀匹配、批量关闭、窄屏宽度、关闭落点）全部在本组件内。
 *
 * 三条边界（与 §9.18 一致）：
 * 1. 只对**菜单能匹配到的路径**开标签（`findActiveTabMenu` 最长前缀匹配），
 *    `/403`、`/404`、未知路径不开标签，但也不清空已有标签；
 * 2. 标签 key 取 `pathname`，忽略 query/hash——筛选条件变化不该多开一个标签；
 * 3. 首页标签（`homeKey`）常驻且不可关闭。
 *
 * 不做页面缓存：切换标签＝重新挂载页面（与点侧栏菜单完全一致），因此标签的文案与图标
 * 一律在渲染时从菜单解析，语言切换后会自动跟随。
 *
 * **路由注入**：本库不引 react-router（同 `SideMenu` 的 `linkAs` 原则）。
 * `pathname` / `search` / `onNavigate` 由宿主传入——`onNavigate` 收到的是**完整地址**
 * （`pathname + 该页最后一次的 query`），宿主直接 `navigate(to)` 即可，无需自己拼 query。
 *
 * **脏页确认注入**：关闭激活标签要先确认再删（顺序不能反，见 §9.18「关闭与落点」），
 * 而"脏"的定义（全局 store / 局部 state）只有宿主知道，故经 `confirmLeave` 注入：
 * 它接收一个"确认通过后要执行的动作"，不确认就不执行。宿主传 `undefined` 表示不做拦截。
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { useLocaleText } from '../locale';
import { TabBar, nextActiveTabKey } from './TabBar';
import { Dropdown, DropdownTrigger } from './Dropdown';
import { Icon } from './Icon';
import {
  NARROW_TAB_MAX_WIDTH,
  closeTab,
  findActiveTabMenu,
  firstTabMenuPath,
  openTab,
  retainTabEntries,
  resolveTabItems,
  syncTabOwner,
  tabTarget,
  useNarrowViewport,
  useTabEntries,
  type PageTabMenu,
} from '../tabs';
import type { TabStyle } from '../theme';

export interface PageTabsProps {
  /** 已归一化的菜单（宿主负责把后端菜单树 / 前端常量菜单转成这个形状，label 已是当前语言） */
  menus: PageTabMenu[];
  /** 当前路径（不含 query）——标签 key 与激活态都取它 */
  pathname: string;
  /** 当前查询串（含前导 `?`，无参数时缺省）——记进标签，切回时复原筛选 */
  search?: string;
  /** 跳转回调；收到的是 `pathname + 该页记住的 query` 拼好的完整地址 */
  onNavigate: (to: string) => void;
  /**
   * 首页标签的 key。缺省取菜单树第一个有路径的节点（与宿主的根重定向同源）；
   * 宿主的重定向目标另有实现时必须显式传入，否则首页标签会指错页面。
   */
  homeKey?: string;
  /** 标签归属账号：账号变化时清空标签（标签是会话级数据，不跨账号复用） */
  ownerId?: string | number;
  /**
   * 命令式离开确认：脏页时先弹确认，用户点了「离开」才执行传入的动作。
   * 不传表示不做拦截（宿主没有全局脏页机制时）。
   */
  confirmLeave?: (proceed: () => void) => void;
  contextMenu?: boolean;
  /** 页签外观风格：card=卡片 / smooth=圆弧 / line=下划线 / capsule=胶囊 / flat=平铺；缺省跟随全局主题 tabStyle */
  tabStyle?: TabStyle;
  /** 高度档位：sm = 28px，md = 32px，lg = 36px；缺省跟随全局主题尺寸 */
  size?: 'sm' | 'md' | 'lg';
  /** 「标签操作」下拉的文案；缺省用组件库内置词条（宿主有自己的 i18n 时可以覆盖） */
  labels?: {
    more?: string;
    closeCurrent?: string;
    closeOthers?: string;
    closeAll?: string;
  };
  className?: string;
  style?: CSSProperties;
}

interface TabContextMenuProps {
  x: number;
  y: number;
  closeCurrentLabel: ReactNode;
  closeOthersLabel: ReactNode;
  closeAllLabel: ReactNode;
  canCloseCurrent: boolean;
  onCloseCurrent: () => void;
  onCloseOthers: () => void;
  onCloseAll: () => void;
  onClose: () => void;
}

function TabContextMenu({
  x,
  y,
  closeCurrentLabel,
  closeOthersLabel,
  closeAllLabel,
  canCloseCurrent,
  onCloseCurrent,
  onCloseOthers,
  onCloseAll,
  onClose,
}: TabContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    const padding = 8;
    setPosition({
      left: Math.min(x, Math.max(padding, window.innerWidth - rect.width - padding)),
      top: Math.min(y, Math.max(padding, window.innerHeight - rect.height - padding)),
    });
  }, [x, y]);

  useEffect(() => {
    const close = (): void => onClose();
    const onPointerDown = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [onClose]);

  const actions = [
    {
      key: 'current',
      label: closeCurrentLabel,
      icon: 'close',
      disabled: !canCloseCurrent,
      onSelect: onCloseCurrent,
    },
    {
      key: 'others',
      label: closeOthersLabel,
      icon: 'copy',
      disabled: false,
      onSelect: onCloseOthers,
    },
    {
      key: 'all',
      label: closeAllLabel,
      icon: 'layers',
      disabled: false,
      onSelect: onCloseAll,
    },
  ];

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      style={{ position: 'fixed', left: position.left, top: position.top, zIndex: 'var(--z-popover)' }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="min-w-[148px] overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-popup animate-menu-in"
    >
      {actions.map((action) => (
        <button
          key={action.key}
          type="button"
          role="menuitem"
          disabled={action.disabled}
          onClick={() => {
            onClose();
            action.onSelect();
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-13 text-ink transition-colors hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icon name={action.icon} size={14} className="shrink-0 opacity-80" />
          <span className="min-w-0 flex-1 truncate">{action.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}

export function PageTabs({
  menus,
  pathname,
  search = '',
  onNavigate,
  homeKey,
  ownerId,
  confirmLeave,
  contextMenu = true,
  labels,
  tabStyle,
  size,
  className,
  style,
}: PageTabsProps) {
  const t = useLocaleText();
  const narrow = useNarrowViewport();
  const tabs = useTabEntries();
  const [tabContext, setTabContext] = useState<{ key: string; x: number; y: number } | null>(null);

  const handleTabContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>, key: string): void => {
      if (!contextMenu) return;
      event.preventDefault();
      event.stopPropagation();
      setTabContext({ key, x: event.clientX, y: event.clientY });
    },
    [contextMenu],
  );
  const closeTabContext = useCallback(() => setTabContext(null), []);

  // 首页标签：宿主给了就用宿主的（其重定向目标可能另有实现），否则取菜单树第一个可落地节点
  const resolvedHomeKey = useMemo(() => homeKey ?? firstTabMenuPath(menus), [homeKey, menus]);

  // 换账号时清空：内存态标签不跨账号复用（新账号未必有这些菜单权限）。
  // 只在账号真的变化时清——进设计器再回来会重挂载本组件，无条件清会把标签全洗掉。
  useEffect(() => {
    syncTabOwner(ownerId);
  }, [ownerId]);

  // 首页标签常驻（账号切换后为新账号重新开启）
  useEffect(() => {
    if (resolvedHomeKey) openTab(resolvedHomeKey);
  }, [resolvedHomeKey, ownerId]);

  // 当前路径命中菜单则登记为一个已打开页面，并记住该页当前 query（切回标签时复原筛选）
  useEffect(() => {
    if (findActiveTabMenu(menus, pathname)) openTab(pathname, search);
  }, [menus, pathname, search, ownerId]);

  // 菜单变化（换账号、被收回权限）后清理已不可达的标签；集合没变就不动，避免 effect 循环
  useEffect(() => {
    const keep = tabs
      .filter((tab) => tab.key === resolvedHomeKey || findActiveTabMenu(menus, tab.key))
      .map((tab) => tab.key);
    if (keep.length !== tabs.length) retainTabEntries(keep);
  }, [menus, resolvedHomeKey, tabs]);

  const items = useMemo(
    () => resolveTabItems(tabs, menus, resolvedHomeKey),
    [tabs, menus, resolvedHomeKey],
  );

  /**
   * 切换标签：脏页由宿主注入的 confirmLeave 拦（这里不重复确认）。
   * 导航地址取 `tabTarget`——带上该页最后一次的 query，列表页的筛选与页码因此得以复原。
   */
  const changeTab = useCallback(
    (key: string) => {
      if (key !== pathname) onNavigate(tabTarget(tabs, key));
    },
    [onNavigate, pathname, tabs],
  );

  /**
   * 关闭标签。
   * 关非激活标签：纯状态操作，不跳转、无需确认。
   * 关激活标签：要先落到邻位，所以必须在**确认之后**才删标签——
   * 否则用户点「留下」时标签已经没了，而页面还在（见 §9.18 的顺序陷阱）。
   */
  const handleClose = useCallback(
    (key: string) => {
      if (key !== pathname) {
        closeTab(key);
        return;
      }
      const next = nextActiveTabKey(items, key, pathname);
      if (!next) return; // 兜底：首页不可关，正常不会走到
      const proceed = (): void => {
        closeTab(key);
        // 落到邻位时同样带上它的 query：否则"关掉当前页后回到的那一页"筛选会丢
        onNavigate(tabTarget(tabs, next));
      };
      if (confirmLeave) confirmLeave(proceed);
      else proceed();
    },
    [items, pathname, tabs, onNavigate, confirmLeave],
  );

  /** 关闭其他：保留首页 + 当前页；不涉及跳转，无需确认 */
  const closeOthers = useCallback(() => {
    retainTabEntries([resolvedHomeKey, pathname]);
  }, [resolvedHomeKey, pathname]);

  const closeOthersFrom = useCallback(
    (key: string) => {
      const proceed = (): void => {
        retainTabEntries([resolvedHomeKey, key]);
        if (pathname !== key && pathname !== resolvedHomeKey) {
          onNavigate(tabTarget(tabs, key));
        }
      };
      if (pathname !== key && pathname !== resolvedHomeKey && confirmLeave) {
        confirmLeave(proceed);
      } else {
        proceed();
      }
    },
    [resolvedHomeKey, pathname, tabs, onNavigate, confirmLeave],
  );

  /** 关闭全部：只留首页并跳回首页（要离开当前页，所以走确认） */
  const closeAll = useCallback(() => {
    if (pathname === resolvedHomeKey) {
      retainTabEntries([resolvedHomeKey]);
      return;
    }
    const proceed = (): void => {
      retainTabEntries([resolvedHomeKey]);
      onNavigate(resolvedHomeKey);
    };
    if (confirmLeave) confirmLeave(proceed);
    else proceed();
  }, [pathname, resolvedHomeKey, onNavigate, confirmLeave]);

  // 菜单还没加载出来时标签为空，不渲染一条空条
  if (items.length === 0) return null;

  return (
    <>
      <TabBar
        size={size}
        tabStyle={tabStyle}
        maxWidth={narrow ? NARROW_TAB_MAX_WIDTH : undefined}
        items={items}
        activeKey={pathname}
        onChange={changeTab}
        onClose={handleClose}
        onItemContextMenu={contextMenu ? handleTabContextMenu : undefined}
        className={cn('shrink-0 border-b border-line px-2 py-1.5 transition-colors', className)}
        style={{ backgroundColor: 'var(--tab-bar-bg, var(--bg-surface))', ...style }}
        extra={
          items.length > 1 ? (
            <Dropdown
              align="right"
              items={[
                {
                  key: 'others',
                  label: labels?.closeOthers ?? t('pageTabs.closeOthers'),
                  icon: 'copy',
                  onSelect: closeOthers,
                },
                {
                  key: 'all',
                  label: labels?.closeAll ?? t('pageTabs.closeAll'),
                  icon: 'close',
                  divider: true,
                  onSelect: closeAll,
                },
              ]}
              trigger={<DropdownTrigger label={labels?.more ?? t('pageTabs.more')} />}
            />
          ) : null
        }
      />
      {tabContext ? (
        <TabContextMenu
          x={tabContext.x}
          y={tabContext.y}
          closeCurrentLabel={labels?.closeCurrent ?? t('pageTabs.closeCurrent')}
          closeOthersLabel={labels?.closeOthers ?? t('pageTabs.closeOthers')}
          closeAllLabel={labels?.closeAll ?? t('pageTabs.closeAll')}
          canCloseCurrent={tabContext.key !== resolvedHomeKey}
          onCloseCurrent={() => handleClose(tabContext.key)}
          onCloseOthers={() => closeOthersFrom(tabContext.key)}
          onCloseAll={closeAll}
          onClose={closeTabContext}
        />
      ) : null}
    </>
  );
}