/**
 * 图标选择器（DOC-05 §9.16）。
 *
 * 用于给菜单 / 权限节点挑一个内置图标：后端 `PermissionNode.icon` 只存**图标标识名**
 * （新增图标只需在 `Icon` 的 PATHS 里加一条），所以对使用者来说"填一个字符串"是唯一契约，
 * 但对人来说记住 96 个名字并不现实——本组件把标识名变成可浏览、可搜索的网格。
 *
 * 设计要点：
 * - 触发器复用 `internal.ts` 的 `CONTROL_BASE`，外观与 `Input` 完全一致：
 *   表单里换掉一个文本输入不该改变行高、描边与焦点环；
 * - 面板 portal 到 `body`（`--z-popover`）：表单常在 Modal / Drawer 里，
 *   就地渲染会被父容器的 `overflow` 裁掉（与 §9.15 折叠态浮层同一个理由）；
 * - 值一定是**图标标识名**（空串表示未设置），不是 SVG。宿主拿到的仍是可直接落库的字符串。
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { useLocaleText } from '../locale';
import { useIsoLayoutEffect } from '../hooks/useIsoLayoutEffect';
import { fieldId } from './Field';
import { Icon, ICON_NAMES } from './Icon';
import { CONTROL_BASE, CONTROL_INVALID, controlClass, type ControlSize } from './internal';

export interface IconPickerProps {
  /** 当前图标标识名；空串 / undefined 表示未选择 */
  value?: string;
  onChange?: (name: string) => void;
  size?: ControlSize;
  /** 校验失败态：红色描边（消息由 Field 呈现） */
  invalid?: boolean;
  /** 配合 Field 使用的字段名，自动生成关联 id */
  name?: string;
  disabled?: boolean;
  placeholder?: string;
  /** 允许清空（默认允许） */
  clearable?: boolean;
  /** 网格列数，默认 8 */
  columns?: number;
  className?: string;
}

/** 网格单元尺寸：36px 是"能看清 18px 线稿图标"与"一屏塞得下"的平衡点 */
const CELL = 36;
/** 面板最小宽度：8 列 × 36px + 内边距，低于这个值单元格会被压扁 */
const MIN_PANEL_WIDTH = 312;
/** 面板最大高度：约 7 行网格 + 搜索框与页脚，再高就会盖住正在编辑的表单 */
const PANEL_MAX_HEIGHT = 320;

/**
 * 按关键字过滤图标名（大小写不敏感的子串匹配）。
 *
 * 后端里的名字形如 `menu-fold` / `screen-pie`，使用者记不住完整拼写，
 * 所以匹配保持"越宽松越好"：`fold` 能命中 `menu-fold`，`MENU` 能命中全部 menu 系。
 * 关键字两侧空白先裁掉，空关键字返回全量（不复制原数组，交给调用方按引用比较）。
 */
export function filterIcons(names: readonly string[], keyword: string): string[] {
  const trimmed = keyword.trim().toLowerCase();
  if (!trimmed) return [...names];
  return names.filter((name) => name.toLowerCase().includes(trimmed));
}

export function IconPicker({
  value = '',
  onChange,
  size = 'md',
  invalid,
  name,
  disabled,
  placeholder,
  clearable = true,
  columns = 8,
  className,
}: IconPickerProps) {
  const t = useLocaleText();
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [hovered, setHovered] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: MIN_PANEL_WIDTH,
  });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const reactId = useId();

  const matched = useMemo(() => filterIcons(ICON_NAMES, keyword), [keyword]);
  // 底部预览条优先显示悬停项，其次当前选中项——鼠标在网格里移动时不必先点就能确认名字
  const preview = hovered ?? (value || null);

  /**
   * 面板贴在触发器下方，宽度不窄于触发器等宽（长图标名不会把面板撑歪）；
   * 下方空间不足且上方放得下时翻转到上方。
   */
  const reposition = useCallback((): void => {
    const trigger = rootRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const panel = panelRef.current;
    const height = panel?.offsetHeight ?? PANEL_MAX_HEIGHT;
    const width = Math.max(rect.width, MIN_PANEL_WIDTH);

    let left = rect.left;
    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);

    let top = rect.bottom + 4;
    if (top + height > window.innerHeight - 8 && rect.top - height - 4 > 8) {
      top = rect.top - height - 4;
    }

    setCoords({ top, left, width });
  }, []);

  // 首帧定位：面板与触发器在同一次提交里挂载，layout 阶段量到的是真实尺寸
  useIsoLayoutEffect(() => {
    if (open) reposition();
  }, [open, reposition]);

  // 每次打开重置搜索词并聚焦：上一次的筛选条件留着只会让人以为"图标变少了"
  useEffect(() => {
    if (!open) return;
    setKeyword('');
    setHovered(null);
    // 聚焦放在下一帧，等 portal 里的 input 真正挂上
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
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
  }, [open, reposition]);

  const select = (iconName: string): void => {
    onChange?.(iconName);
    setOpen(false);
  };

  const clear = (event: ReactMouseEvent): void => {
    event.stopPropagation();
    onChange?.('');
  };

  const triggerId = name ? fieldId(name) : undefined;
  const listId = `${triggerId ?? reactId}-listbox`;
  const showClear = clearable && value !== '' && !disabled;

  return (
    <div ref={rootRef} className={cn('group relative flex items-center', className)}>
      <button
        type="button"
        id={triggerId}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          CONTROL_BASE,
          controlClass(size),
          'flex cursor-pointer items-center gap-2 text-left',
          size === 'lg' ? 'pr-8' : 'pr-7',
          !value && 'text-ink-3',
          invalid && CONTROL_INVALID,
          open && 'border-brand ring-2 ring-brand/15',
        )}
      >
        {value ? (
          <>
            <Icon name={value} size={16} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{value}</span>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate">{placeholder ?? t('iconPicker.placeholder')}</span>
        )}
      </button>

      {/* 右侧图标区：清除按钮与箭头是触发器的兄弟节点（不在 button 里嵌交互元素，同 Select） */}
      <div className="pointer-events-none absolute right-2 flex items-center justify-center gap-0.5">
        {showClear ? (
          <button
            type="button"
            aria-label={t('iconPicker.clear')}
            tabIndex={-1}
            onClick={clear}
            onMouseDown={(event) => event.preventDefault()}
            className="pointer-events-auto hidden rounded-full p-0.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink group-hover:flex"
          >
            <Icon name="close" size={12} strokeWidth={2.2} />
          </button>
        ) : null}
        <Icon
          name={open ? 'chevron-up' : 'chevron-down'}
          size={13}
          strokeWidth={2.2}
          className="shrink-0 text-ink-3"
        />
      </div>

      {open
        ? createPortal(
            <div
              ref={panelRef}
              style={{
                position: 'fixed',
                top: coords.top,
                left: coords.left,
                width: coords.width,
                maxHeight: PANEL_MAX_HEIGHT,
                zIndex: 'var(--z-popover)',
              }}
              className="animate-menu-in flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-popup"
            >
              <div className="shrink-0 border-b border-line p-2">
                <div className="relative">
                  <Icon
                    name="search"
                    size={13}
                    className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-3"
                  />
                  <input
                    ref={searchRef}
                    value={keyword}
                    aria-label={t('iconPicker.search')}
                    placeholder={t('iconPicker.search')}
                    onChange={(event) => setKeyword(event.target.value)}
                    className={cn(CONTROL_BASE, controlClass('sm'), 'pl-7')}
                  />
                </div>
              </div>

              {matched.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-ink-3">{t('iconPicker.empty')}</p>
              ) : (
                <div
                  id={listId}
                  role="listbox"
                  aria-label={t('iconPicker.listLabel')}
                  onMouseLeave={() => setHovered(null)}
                  className="min-h-0 flex-1 overflow-y-auto p-2"
                >
                  <div
                    className="grid gap-1"
                    style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
                  >
                    {matched.map((iconName) => {
                      const selected = iconName === value;
                      return (
                        <button
                          key={iconName}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          aria-label={iconName}
                          title={iconName}
                          onClick={() => select(iconName)}
                          onMouseEnter={() => setHovered(iconName)}
                          style={{ height: CELL }}
                          className={cn(
                            'flex items-center justify-center rounded-md transition-colors',
                            selected
                              ? 'bg-brand-subtle text-ink-brand ring-1 ring-brand/40'
                              : 'text-ink-2 hover:bg-canvas hover:text-ink',
                          )}
                        >
                          <Icon name={iconName} size={18} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex h-9 shrink-0 items-center gap-2 border-t border-line px-3 text-11 text-ink-3">
                {preview ? (
                  <>
                    <Icon name={preview} size={14} className="shrink-0 text-ink-2" />
                    <span className="min-w-0 flex-1 truncate font-mono text-ink-2">{preview}</span>
                  </>
                ) : (
                  <span className="min-w-0 flex-1 truncate">{placeholder ?? t('iconPicker.placeholder')}</span>
                )}
                <span className="shrink-0">{t('iconPicker.count', { count: matched.length })}</span>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
