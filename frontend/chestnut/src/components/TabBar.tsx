/**
 * 可关闭页签条（DOC-05 §9.17）。
 *
 * 与 `Tabs` 的分工：`Tabs` 是页内切换（line / capsule 两形态，不处理关闭与溢出）；
 * 本组件是"标签栏"语义——页签可以关掉、数量会横向溢出、当前页签始终滚在视野内。
 *
 * 支持 5 种外观风格：
 * - card: 经典独立卡片（带边框与间距）
 * - smooth: 谷歌圆弧风格（平滑圆角，active 态浮起与内容无缝衔接）
 * - line: 极简下划线风格（无独立卡片框，底部指示线）
 * - capsule: 胶囊风格（椭圆 pill 形态）
 * - flat: 平铺风格（连片无间隙边框）
 *
 * 支持 3 档全局尺寸密度（sm / md / lg），默认跟随全局主题设置。
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { cn } from '../utils/cn';
import { useLocaleText } from '../locale';
import { useTheme, type TabStyle } from '../theme';
import { Icon } from './Icon';
import { Badge } from './Badge';

export interface TabBarItem {
  key: string;
  label: ReactNode;
  /** 内置图标标识名（同 Icon 的 ICON_NAMES） */
  icon?: string;
  /** 计数徽标（如"我创建的 4 个"） */
  count?: number;
  disabled?: boolean;
  /** 单项覆盖是否可关闭；缺省取 TabBarProps.closable */
  closable?: boolean;
}

export interface TabBarProps {
  items: TabBarItem[];
  activeKey: string;
  onChange: (key: string) => void;
  /**
   * 关闭回调，同时是"可关闭"的能力开关：不传则整个组件不渲染关闭按钮。
   * 关闭后把 activeKey 切到哪一个是调用方的决定（可用 `nextActiveTabKey`）。
   */
  onClose?: (key: string) => void;
  onItemContextMenu?: (event: ReactMouseEvent<HTMLElement>, key: string) => void;
  /** 整体是否可关闭（`false` 可临时收掉全部关闭按钮，如只读状态） */
  closable?: boolean;
  /** 高度档位：sm = 28px，md = 32px，lg = 36px；缺省跟随全局主题尺寸 */
  size?: 'sm' | 'md' | 'lg';
  /** 页签外观风格：card=卡片 / smooth=圆弧 / line=下划线 / capsule=胶囊 / flat=平铺；缺省跟随全局主题 tabStyle */
  tabStyle?: TabStyle;
  /** 单个页签最大宽度（px），超出省略号；宽度不一致的标签名会把整条撑得疏密不均 */
  maxWidth?: number;
  /** 右侧常驻操作区（新建页签 / 更多操作） */
  extra?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

const DEFAULT_MAX_WIDTH = 160;

const CARD_SIZE: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-7',
  md: 'h-8',
  lg: 'h-9',
};

const TEXT_SIZE: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'text-12',
  md: 'text-13',
  lg: 'text-14',
};

const CONTAINER_STYLE: Record<TabStyle, string> = {
  card: 'gap-1.5',
  smooth: 'gap-1 pt-1',
  line: 'gap-1 border-b border-line',
  capsule: 'gap-1.5',
  flat: 'gap-0 border-b border-line',
};

function tabItemClass(
  style: TabStyle,
  active: boolean,
  size: 'sm' | 'md' | 'lg',
  disabled?: boolean,
): string {
  const base = cn(
    'group relative flex shrink-0 items-center transition-all',
    CARD_SIZE[size],
    disabled && 'cursor-not-allowed opacity-50',
  );

  if (style === 'smooth') {
    return cn(
      base,
      'rounded-t-lg rounded-b-none border-b-0 px-0.5',
      active
        ? 'border-t-2 border-t-brand border-x border-line bg-surface font-medium text-ink-brand shadow-xs -mb-px z-10'
        : 'border border-transparent bg-transparent text-ink-2 hover:bg-hover/70 hover:text-ink',
      !active &&
        'before:absolute before:left-[-1px] before:top-2 before:bottom-2 before:w-[1px] before:bg-line/60 first:before:hidden',
    );
  }

  if (style === 'line') {
    return cn(
      base,
      'rounded-none border-0 bg-transparent px-0.5',
      active
        ? 'font-medium text-ink-brand after:absolute after:bottom-0 after:left-1 after:right-1 after:h-0.5 after:rounded-full after:bg-brand z-10'
        : 'text-ink-2 hover:bg-hover/60 hover:text-ink rounded',
    );
  }

  if (style === 'capsule') {
    return cn(
      base,
      'rounded-full border',
      active
        ? 'border-brand/50 bg-brand-subtle font-medium text-ink-brand shadow-xs ring-1 ring-brand/20'
        : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink',
    );
  }

  if (style === 'flat') {
    return cn(
      base,
      'rounded-none border-r border-t border-line first:border-l bg-canvas text-ink-2',
      active
        ? 'border-t-2 border-t-brand border-x border-line bg-surface font-medium text-ink-brand -mb-px z-10'
        : 'hover:bg-surface/80 hover:text-ink',
    );
  }

  // card (default)
  return cn(
    base,
    'rounded-md border',
    active
      ? 'border-brand/40 bg-brand-subtle text-ink-brand'
      : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink',
  );
}

/**
 * 关闭页签后应该激活哪一个：右邻优先，关闭末项时回退左邻；没有页签可激活时返回空串。
 */
export function nextActiveTabKey(
  items: readonly TabBarItem[],
  closedKey: string,
  activeKey: string,
): string {
  if (items.length === 0) return '';
  if (closedKey !== activeKey) return activeKey;
  const index = items.findIndex((item) => item.key === closedKey);
  if (index < 0) return activeKey;
  const rest = items.filter((item) => item.key !== closedKey);
  if (rest.length === 0) return '';
  return items[index + 1]?.key ?? items[index - 1]?.key ?? '';
}

export function TabBar({
  items,
  activeKey,
  onChange,
  onClose,
  onItemContextMenu,
  closable,
  size,
  tabStyle,
  maxWidth = DEFAULT_MAX_WIDTH,
  extra,
  className,
  style,
}: TabBarProps) {
  const t = useLocaleText();
  const theme = useTheme();
  const resolvedTabStyle: TabStyle = tabStyle ?? theme.tabStyle ?? 'card';
  const resolvedSize: 'sm' | 'md' | 'lg' = (size ?? theme.size ?? 'md') as 'sm' | 'md' | 'lg';

  const listRef = useRef<HTMLDivElement | null>(null);
  const canClose = Boolean(onClose) && (closable ?? true);
  // 溢出侧渐隐：只判断"这一侧还有没有内容"，不跟踪具体滚动量
  const [fade, setFade] = useState({ left: false, right: false });

  const syncFade = useCallback((): void => {
    const list = listRef.current;
    if (!list) return;
    const max = list.scrollWidth - list.clientWidth;
    setFade({ left: list.scrollLeft > 1, right: max > 1 && list.scrollLeft < max - 1 });
  }, []);

  // 页签多到溢出时，激活项可能在可视区之外（含首次挂载就带上来的深链）
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    syncFade();
  }, [activeKey, items.length, syncFade]);

  // 容器尺寸变化（侧栏折叠、窗口缩放）会改变溢出与否
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncFade);
    ro.observe(list);
    return () => ro.disconnect();
  }, [syncFade]);

  return (
    <div className={cn('flex items-center gap-2', className)} style={style}>
      <div
        ref={listRef}
        role="tablist"
        onScroll={syncFade}
        style={{
          scrollbarWidth: 'none',
          ...(fade.left || fade.right
            ? {
                maskImage: `linear-gradient(to right, ${fade.left ? 'transparent, black 24px' : 'black'}, ${
                  fade.right ? 'black calc(100% - 24px), transparent' : 'black'
                })`,
                WebkitMaskImage: `linear-gradient(to right, ${
                  fade.left ? 'transparent, black 24px' : 'black'
                }, ${fade.right ? 'black calc(100% - 24px), transparent' : 'black'})`,
              }
            : {}),
        }}
        className={cn(
          'scrollbar-none flex min-w-0 flex-1 items-center overflow-x-auto',
          CONTAINER_STYLE[resolvedTabStyle],
        )}
      >
        {items.map((item) => {
          const active = item.key === activeKey;
          const showClose = canClose && !item.disabled && (item.closable ?? true);

          return (
            <div
              key={item.key}
              role="presentation"
              data-active={active ? 'true' : undefined}
              onContextMenu={
                onItemContextMenu
                  ? (event) => onItemContextMenu(event, item.key)
                  : undefined
              }
              className={tabItemClass(resolvedTabStyle, active, resolvedSize, item.disabled)}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                disabled={item.disabled}
                onClick={() => onChange(item.key)}
                style={{ maxWidth }}
                className={cn(
                  'inline-flex h-full min-w-0 items-center gap-1.5 whitespace-nowrap transition-colors',
                  resolvedTabStyle === 'capsule' ? 'pl-3' : 'pl-2.5',
                  showClose
                    ? (resolvedTabStyle === 'capsule' ? 'pr-1.5' : 'pr-1')
                    : (resolvedTabStyle === 'capsule' ? 'pr-3' : 'pr-2.5'),
                  TEXT_SIZE[resolvedSize],
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/25',
                  item.disabled && 'cursor-not-allowed',
                )}
              >
                {item.icon ? (
                  <Icon
                    name={item.icon}
                    size={resolvedSize === 'lg' ? 15 : 13}
                    strokeWidth={1.6}
                    className="shrink-0"
                  />
                ) : null}
                <span className={cn('truncate', active && 'font-medium')}>{item.label}</span>
                {item.count !== undefined ? (
                  <Badge count={item.count} tone={active ? 'brand' : 'neutral'} hiddenWhenZero />
                ) : null}
              </button>

              {showClose ? (
                <button
                  type="button"
                  aria-label={t('tabBar.close')}
                  tabIndex={-1}
                  onClick={() => onClose?.(item.key)}
                  className={cn(
                    'shrink-0 rounded-full p-0.5 text-ink-3 transition-colors hover:bg-canvas hover:text-ink',
                    resolvedTabStyle === 'capsule' ? 'mr-2' : 'mr-1.5',
                  )}
                >
                  <Icon name="close" size={resolvedSize === 'lg' ? 13 : 11} strokeWidth={2} />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {extra ? <div className="flex shrink-0 items-center gap-1">{extra}</div> : null}
    </div>
  );
}
