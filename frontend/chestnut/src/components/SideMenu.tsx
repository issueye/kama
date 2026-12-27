/**
 * 侧边栏导航（后台骨架 · DOC-05 §6.1 / §9.15）。
 *
 * 收编自 BigBI / lsd / cc / 基础数据 / 网关 / 后台模板 六套宿主各自的 `Sidebar.tsx`：
 * 菜单树由调用方传入（后端 `/api/auth/menus` 或前端静态注册表按权限过滤），
 * 本组件只负责呈现与交互，不关心菜单来源，也不依赖任何路由库。
 *
 * 关键约定：
 * - 展开 `212px` / 折叠 `56px`（§6.1）。折叠宽度用 `w-14`，不再写 `w-[60px]`；
 * - 当前项 = `--brand-subtle-bg` 底 + 左侧 `2px` 品牌条；折叠态下这个"我在哪"的
 *   标识上移到持有当前页的一级分组——否则图标列里完全看不出当前位置；
 * - **折叠态浮层必须 portal**：`<nav>` 是 `overflow-y-auto`，而按 CSS 规范，
 *   一个轴的 overflow 不是 `visible` 时另一轴的 `visible` 会被算成 `auto`，
 *   于是就地渲染的浮层（以及纯 CSS 定位的 `Tooltip`）横向必然被裁掉；
 * - 折叠态叶子项的标签也走同一个浮层（渲染成 tooltip 样式的小胶囊），
 *   换句话说折叠态「子菜单浮层」与「图标 tooltip」是同一套机制，
 *   不叠两层浮层、也不会出现"提示框和子菜单抢位置"的抖动；
 * - 列表自带 `m-0 p-0 list-none`：本库刻意不带 Tailwind preflight（§14.1），
 *   宿主若没做全局 reset，浏览器 UA 的 `ul { padding-inline-start: 40px }` 与
 *   列表标记就会漏出来，两级嵌套正好多出 80px 缩进、把菜单文字挤成"数…"。
 *   组件自己的列表必须自己声明 reset，不能指望宿主。
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { useLocaleText } from '../locale';
import { useIsoLayoutEffect } from '../hooks/useIsoLayoutEffect';
import { Icon } from './Icon';

export type SideMenuId = string | number;

export interface SideMenuItem {
  /** 唯一键，用于展开态与浮层的定位锚点 */
  id: SideMenuId;
  /** 显示名。多语言在宿主侧解析好再传进来，组件不引入 i18n 依赖 */
  label: string;
  /** 图标：直接给节点（`<Icon name="..." />` 或任意元素）；不给则该项只剩文字 */
  icon?: ReactNode;
  /** 路由路径；无 path 表示只作分组，不可跳转 */
  path?: string;
  children?: SideMenuItem[];
  disabled?: boolean;
}

/** 链接渲染契约：宿主传 `react-router` 的 `NavLink` / `Link`，不传则退化成 `<a href>` */
export interface SideMenuLinkProps {
  to: string;
  className?: string;
  title?: string;
  'aria-label'?: string;
  'aria-current'?: 'page' | undefined;
  children?: ReactNode;
  onClick?: () => void;
}

export interface SideMenuProps {
  items: SideMenuItem[];
  /**
   * 当前路由路径。用于高亮与"哪个分组持有当前页"。
   * 宿主若已有更精确的解析（如 BigBI 的 `findActiveMenu`），传解析结果即可；
   * 直接传 `location.pathname` 也可以，匹配规则见 `isPathActive`。
   */
  activePath?: string;
  collapsed?: boolean;
  /** 不传则不渲染底部折叠按钮（少数嵌入场景不需要） */
  onToggleCollapsed?: () => void;
  accordion?: boolean;
  /** 顶部品牌区 */
  brand?: { title: string; logo?: ReactNode; logoBackground?: boolean };
  /** 底部版本号，仅展开态显示 */
  version?: string;
  /** 菜单为空时的提示文案，默认取内建词条 */
  emptyText?: string;
  linkAs?: ComponentType<SideMenuLinkProps>;
  /**
   * 窄屏抽屉模式：只有传了 `onCloseMobile` 才会启用。
   * 未启用时侧栏在窄屏照常占位（保持既有宿主行为，避免改完小屏侧栏直接消失）。
   */
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  className?: string;
}

/** 浮层开合延迟：悬停 120ms 才开（扫过图标阵列不误触），移出 180ms 才关（够移到浮层里） */
const OPEN_DELAY = 120;
const CLOSE_DELAY = 180;
/** 浮层与触发图标之间的水平间隙 */
const FLYOUT_GAP = 8;
/** 二级菜单的缩进：让子项图标大致对齐父级文字左缘 */
const NESTED_PAD = 'pl-[42px]';

/**
 * 路径命中判定：相等，或 `activePath` 是 `itemPath` 的子路径。
 * 例：`/bi/dataset` 命中 `/bi/dataset/12/edit`；而 `/` 只认同等，不吞掉一切。
 */
export function isPathActive(itemPath: string | undefined, activePath: string | undefined): boolean {
  if (!itemPath || !activePath) return false;
  if (itemPath === activePath) return true;
  if (itemPath === '/') return false;
  return activePath.startsWith(itemPath.endsWith('/') ? itemPath : `${itemPath}/`);
}

/**
 * 找出所有"间接持有当前页"的分组 id（即当前项的各级祖先）。
 * 折叠态用它决定哪个一级图标要亮起来，展开态也用它决定自动展开哪一组。
 */
export function collectActiveGroupIds(items: SideMenuItem[], activePath?: string): Set<SideMenuId> {
  const out = new Set<SideMenuId>();

  const walk = (nodes: SideMenuItem[], ancestors: SideMenuId[]): void => {
    for (const node of nodes) {
      if (isPathActive(node.path, activePath)) {
        for (const id of ancestors) out.add(id);
      }
      if (node.children?.length) walk(node.children, [...ancestors, node.id]);
    }
  };

  walk(items, []);
  return out;
}

export function primaryActiveGroupId(
  items: SideMenuItem[],
  activePath?: string,
): SideMenuId | null {
  for (const item of items) {
    if (!item.children?.length) continue;
    if (isPathActive(item.path, activePath) || collectActiveGroupIds([item], activePath).has(item.id)) {
      return item.id;
    }
  }
  return null;
}

/** 无 path 的节点不可跳转，退化成纯展示行（目录节点） */
function hasChildren(item: SideMenuItem): boolean {
  return Boolean(item.children?.length);
}

function DefaultLink({
  to,
  className,
  title,
  children,
  onClick,
  'aria-label': ariaLabel,
  'aria-current': ariaCurrent,
}: SideMenuLinkProps) {
  return (
    <a
      href={to}
      className={className}
      title={title}
      onClick={onClick}
      aria-label={ariaLabel}
      aria-current={ariaCurrent}
    >
      {children}
    </a>
  );
}

function ItemIcon({ icon }: { icon?: ReactNode }) {
  if (!icon) return null;
  return <span className="inline-flex size-4 shrink-0 items-center justify-center">{icon}</span>;
}

/** 当前项左侧的品牌条：`2px` 宽，垂直居中（§6.1）。父级需要 `relative` */
function ActiveBar() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-brand"
    />
  );
}

/* ------------------------------------------------------------------ *
 * 展开态
 * ------------------------------------------------------------------ */

function ExpandedGroup({
  group,
  activePath,
  activeGroups,
  LinkBase,
  depth = 0,
  open: controlledOpen,
  onOpenChange,
}: {
  group: SideMenuItem;
  activePath?: string;
  activeGroups: Set<SideMenuId>;
  LinkBase: ComponentType<SideMenuLinkProps>;
  depth?: number;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const containsActive = activeGroups.has(group.id);
  const [localOpen, setLocalOpen] = useState(true);
  const open = controlledOpen ?? localOpen;

  useEffect(() => {
    if (!onOpenChange && containsActive) setLocalOpen(true);
  }, [containsActive, onOpenChange]);

  const toggle = (): void => {
    const next = !open;
    if (onOpenChange) onOpenChange(next);
    else setLocalOpen(next);
  };

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        data-side-menu-item="true"
        data-nested={depth > 0 ? 'true' : undefined}
        className={cn(
          'relative flex w-full select-none items-center gap-2.5 rounded-md px-3 py-2 text-13 text-ink-3',
          'transition-colors hover:bg-canvas hover:text-ink',
          depth > 0 && NESTED_PAD,
        )}
      >
        <ItemIcon icon={group.icon} />
        <span className="min-w-0 flex-1 truncate text-left font-medium">{group.label}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={12} strokeWidth={2.2} />
      </button>

      {open ? (
        <ul className="m-0 mt-0.5 flex list-none flex-col gap-0.5 p-0">
          {group.children?.map((child) =>
            hasChildren(child) ? (
              <ExpandedGroup
                key={child.id}
                group={child}
                activePath={activePath}
                activeGroups={activeGroups}
                LinkBase={LinkBase}
                depth={depth + 1}
              />
            ) : (
              <ExpandedLeaf
                key={child.id}
                item={child}
                activePath={activePath}
                LinkBase={LinkBase}
                nested
              />
            ),
          )}
        </ul>
      ) : null}
    </li>
  );
}

function ExpandedLeaf({
  item,
  activePath,
  LinkBase,
  nested = false,
}: {
  item: SideMenuItem;
  activePath?: string;
  LinkBase: ComponentType<SideMenuLinkProps>;
  nested?: boolean;
}) {
  const active = isPathActive(item.path, activePath);
  const className = cn(
    'relative flex select-none items-center gap-2.5 rounded-md px-3 py-2 text-13 transition-colors',
    active ? 'bg-brand-subtle font-medium text-ink-brand' : 'text-ink-2 hover:bg-canvas hover:text-ink',
    nested && NESTED_PAD,
  );

  if (!item.path || item.disabled) {
    return (
      <li>
        <span
          data-side-menu-item="true"
          data-nested={nested ? 'true' : undefined}
          aria-disabled={item.disabled || undefined}
          className={cn(className, 'cursor-default opacity-70')}
        >
          <ItemIcon icon={item.icon} />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
        </span>
      </li>
    );
  }

  return (
    <li>
      <LinkBase
        to={item.path}
        data-side-menu-item="true"
        data-nested={nested ? 'true' : undefined}
        className={className}
        aria-current={active ? 'page' : undefined}
      >
        {active ? <ActiveBar /> : null}
        <ItemIcon icon={item.icon} />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
      </LinkBase>
    </li>
  );
}

/* ------------------------------------------------------------------ *
 * 折叠态（图标列 + portal 浮层）
 * ------------------------------------------------------------------ */

const ICON_ROW =
  'relative flex size-10 select-none items-center justify-center rounded-md transition-colors';

function CollapsedNav({
  items,
  activePath,
  activeGroups,
  LinkBase,
}: {
  items: SideMenuItem[];
  activePath?: string;
  activeGroups: Set<SideMenuId>;
  LinkBase: ComponentType<SideMenuLinkProps>;
}) {
  const t = useLocaleText();
  const [openId, setOpenId] = useState<SideMenuId | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const navRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const anchors = useRef(new Map<SideMenuId, HTMLElement>());
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);

  const clearTimers = useCallback((): void => {
    if (openTimer.current !== null) {
      window.clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const closeNow = useCallback((): void => {
    clearTimers();
    setOpenId(null);
  }, [clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  /** 浮层位置：贴在图标右侧；下方空间不够时整体上移，保证不跑出视口 */
  const reposition = useCallback((): void => {
    if (openId === null) return;
    const anchor = anchors.current.get(openId);
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const panel = panelRef.current;
    const height = panel?.offsetHeight ?? 0;

    let top = rect.top;
    if (height && top + height > window.innerHeight - 8) {
      top = Math.max(8, window.innerHeight - 8 - height);
    }

    setCoords({ top, left: rect.right + FLYOUT_GAP });
  }, [openId]);

  // 首帧定位：浮层与触发图标在同一次提交里挂载，layout 阶段量到的是真实尺寸
  useIsoLayoutEffect(() => {
    reposition();
  }, [reposition]);

  useEffect(() => {
    if (openId === null) return;

    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (navRef.current?.contains(target)) return;
      closeNow();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closeNow();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);

    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [openId, closeNow, reposition]);

  // 换页即收：避免导航后浮层还停在原地，指向的却是上一页的分组
  useEffect(() => {
    closeNow();
  }, [activePath, closeNow]);

  const scheduleOpen = (id: SideMenuId): void => {
    if (openId === id) {
      clearTimers();
      return;
    }
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    if (openTimer.current !== null) window.clearTimeout(openTimer.current);
    openTimer.current = window.setTimeout(() => setOpenId(id), OPEN_DELAY);
  };

  const scheduleClose = (): void => {
    if (openTimer.current !== null) {
      window.clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpenId(null), CLOSE_DELAY);
  };

  const registerAnchor = (id: SideMenuId) => (node: HTMLElement | null) => {
    if (node) anchors.current.set(id, node);
    else anchors.current.delete(id);
  };

  const openItem = openId === null ? null : (items.find((item) => item.id === openId) ?? null);
  const HIGHLIGHTED = 'bg-brand-subtle font-medium text-ink-brand';

  return (
    <nav ref={navRef} aria-label={t('sideMenu.nav')} className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {items.map((item) => {
          const containsActive = activeGroups.has(item.id);
          const active = isPathActive(item.path, activePath) || containsActive;
          const rowClass = cn(
            ICON_ROW,
            active
              ? HIGHLIGHTED
              : item.disabled
                ? 'text-ink-3 opacity-70'
                : 'text-ink-2 hover:bg-canvas hover:text-ink',
          );
          const rowInner = (
            <>
              {active ? <ActiveBar /> : null}
              <ItemIcon icon={item.icon} />
            </>
          );

          return (
            // 悬停 / 聚焦统一挂在 <li>：它同时是浮层的定位锚点，
            // 三种行（分组 / 不可点 / 叶子）因此行为一致，
            // 也不用指望宿主传入的链接组件会转发 onMouseEnter
            <li
              key={item.id}
              ref={registerAnchor(item.id)}
              className="flex justify-center"
              onMouseEnter={() => scheduleOpen(item.id)}
              onMouseLeave={scheduleClose}
            >
              {hasChildren(item) ? (
                // 分组：按钮，点击/悬停弹出子菜单浮层
                <button
                  type="button"
                  // 折叠态的可读名称走 aria-label：原生 title 会和我们自己的浮层
                  // 各弹一个提示框，所以这里刻意不写 title
                  aria-label={item.label}
                  aria-haspopup="menu"
                  aria-expanded={openId === item.id}
                  onFocus={() => scheduleOpen(item.id)}
                  onBlur={scheduleClose}
                  onClick={(event: ReactMouseEvent) => {
                    event.stopPropagation();
                    if (openId === item.id) closeNow();
                    else {
                      clearTimers();
                      setOpenId(item.id);
                    }
                  }}
                  className={cn(ICON_ROW, active ? HIGHLIGHTED : 'text-ink-2 hover:bg-canvas hover:text-ink')}
                >
                  {rowInner}
                </button>
              ) : !item.path || item.disabled ? (
                // 无路由的占位行：悬停仍给名称，但不可点
                <span
                  aria-label={item.label}
                  aria-disabled={item.disabled || undefined}
                  className={cn(rowClass, 'cursor-default')}
                >
                  {rowInner}
                </span>
              ) : (
                // 叶子项：链接本体可点，悬停只借同一个浮层显示名称（tooltip 语义）
                <LinkBase
                  to={item.path}
                  className={rowClass}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={closeNow}
                >
                  {rowInner}
                </LinkBase>
              )}
            </li>
          );
        })}
      </ul>

      {openItem
        ? createPortal(
            <div
              ref={panelRef}
              style={{ position: 'fixed', top: coords.top, left: coords.left, zIndex: 'var(--z-popover)' }}
              onMouseEnter={clearTimers}
              onMouseLeave={scheduleClose}
              className="animate-menu-in"
              // 浮层挂在 body 上，nav 的滚动/裁剪都管不到它
              role={hasChildren(openItem) ? 'menu' : 'tooltip'}
            >
              {hasChildren(openItem) ? (
                <div className="min-w-[176px] overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-popup">
                  <div className="px-3 pb-1 pt-1.5 text-11 text-ink-3">{openItem.label}</div>
                  {openItem.children?.map((child) => {
                    const childActive = isPathActive(child.path, activePath);
                    const childClass = cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 text-left text-13 transition-colors',
                      childActive ? 'bg-brand-subtle font-medium text-ink-brand' : 'text-ink hover:bg-canvas',
                    );
                    const childInner = (
                      <>
                        <ItemIcon icon={child.icon} />
                        <span className="min-w-0 flex-1 truncate">{child.label}</span>
                      </>
                    );

                    if (!child.path) {
                      return (
                        <span key={child.id} className={cn(childClass, 'cursor-default opacity-70')}>
                          {childInner}
                        </span>
                      );
                    }
                    return (
                      <LinkBase
                        key={child.id}
                        to={child.path}
                        className={childClass}
                        aria-current={childActive ? 'page' : undefined}
                        onClick={closeNow}
                      >
                        {childInner}
                      </LinkBase>
                    );
                  })}
                </div>
              ) : (
                <div className="whitespace-nowrap rounded bg-tip px-2 py-1 text-xs leading-snug text-tip-fg shadow-popup">
                  {openItem.label}
                </div>
              )}
            </div>,
            document.body,
          )
        : null}
    </nav>
  );
}

/* ------------------------------------------------------------------ *
 * 外壳
 * ------------------------------------------------------------------ */

export function SideMenu({
  items,
  activePath,
  collapsed = false,
  onToggleCollapsed,
  accordion = false,
  brand,
  version,
  emptyText,
  linkAs,
  mobileOpen,
  onCloseMobile,
  className,
}: SideMenuProps) {
  const t = useLocaleText();
  const LinkBase = linkAs ?? DefaultLink;
  const activeGroups = useMemo(() => collectActiveGroupIds(items, activePath), [items, activePath]);
  const [accordionGroupId, setAccordionGroupId] = useState<SideMenuId | null>(null);
  const activeGroupId = useMemo(
    () => primaryActiveGroupId(items, activePath),
    [items, activePath],
  );

  useEffect(() => {
    if (accordion && activeGroupId !== null) setAccordionGroupId(activeGroupId);
  }, [accordion, activeGroupId]);

  const drawerMode = typeof onCloseMobile === 'function';
  const empty = items.length === 0;

  return (
    <aside
      data-sidebar
      className={cn(
        'z-drawer flex h-full shrink-0 flex-col border-r border-line bg-surface transition-[width]',
        collapsed ? 'w-14' : 'w-[212px]',
        drawerMode && 'max-lg:fixed max-lg:bottom-0 max-lg:left-0 max-lg:right-0 max-lg:top-[var(--h-header)] max-lg:w-[212px] max-lg:shadow-popup',
        drawerMode && (mobileOpen ? 'max-lg:translate-x-0' : 'max-lg:-translate-x-full'),
        className,
      )}
    >
      {brand ? (
        <div
          className={cn(
            'flex h-header shrink-0 items-center gap-2 border-b border-line',
            collapsed ? 'justify-center px-0' : 'px-4',
          )}
        >
          <span
            className={cn(
              'flex size-7 shrink-0 items-center justify-center',
              brand.logoBackground === false ? '' : 'rounded-md bg-brand text-brand-fg',
            )}
          >
            {brand.logo}
          </span>
          {collapsed ? null : (
            <span className="min-w-0 flex-1 truncate text-16 font-semibold tracking-tight text-ink">
              {brand.title}
            </span>
          )}
        </div>
      ) : null}

      {empty ? (
        <p className="min-h-0 flex-1 px-3 py-6 text-center text-xs leading-relaxed text-ink-3">
          {emptyText ?? t('sideMenu.empty')}
        </p>
      ) : collapsed ? (
        <CollapsedNav
          items={items}
          activePath={activePath}
          activeGroups={activeGroups}
          LinkBase={LinkBase}
        />
      ) : (
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {items.map((item) =>
              hasChildren(item) ? (
                <ExpandedGroup
                  key={item.id}
                  group={item}
                  activePath={activePath}
                  activeGroups={activeGroups}
                  LinkBase={LinkBase}
                  open={accordion ? accordionGroupId === item.id : undefined}
                  onOpenChange={
                    accordion
                      ? (open) => setAccordionGroupId(open ? item.id : null)
                      : undefined
                  }
                />
              ) : (
                <ExpandedLeaf key={item.id} item={item} activePath={activePath} LinkBase={LinkBase} />
              ),
            )}
          </ul>
        </nav>
      )}

      <div
        className={cn(
          'flex h-11 shrink-0 items-center border-t border-line px-2',
          collapsed ? 'justify-center' : 'justify-between',
        )}
      >
        {!collapsed && version ? <span className="text-11 text-ink-3">{version}</span> : null}

        {onToggleCollapsed ? (
          <button
            type="button"
            aria-label={collapsed ? t('sideMenu.expand') : t('sideMenu.collapse')}
            onClick={onToggleCollapsed}
            className="inline-flex size-7 items-center justify-center rounded text-ink-3 transition-colors hover:bg-canvas hover:text-ink"
          >
            <Icon name={collapsed ? 'menu-unfold' : 'menu-fold'} size={15} />
          </button>
        ) : null}

        {drawerMode && mobileOpen ? (
          <button
            type="button"
            aria-label={t('sideMenu.close')}
            onClick={onCloseMobile}
            className="inline-flex size-7 items-center justify-center rounded text-ink-3 transition-colors hover:bg-canvas hover:text-ink lg:hidden"
          >
            <Icon name="close" size={15} />
          </button>
        ) : null}
      </div>
    </aside>
  );
}
