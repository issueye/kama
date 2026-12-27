import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { CONTROL_BASE, controlClass, CONTROL_INVALID, type ControlSize } from './internal';
import { fieldId } from './Field';
import { useLocaleText } from '../locale';

export interface SelectOption<V extends string | number = string> {
  value: V;
  label: string;
  /** 单个选项不可选 */
  disabled?: boolean;
  /** 归入的分组名；同一 optLabel 的选项会合并渲染为一个分组标题 */
  optLabel?: string;
}

export interface SelectProps<V extends string | number = string>
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value' | 'onChange' | 'size' | 'children'> {
  options: SelectOption<V>[];
  /** 受控值；空串/undefined 表示未选 */
  value?: V | '' | null;
  onChange?: (value: V | '') => void;
  /** 占位项文案，传 null 关闭占位（此时 value 必须有值） */
  placeholder?: string | null;
  size?: ControlSize;
  invalid?: boolean;
  /** 显示尾部清除按钮，点一下回到未选状态（需 placeholder 存在或 nullable 语义） */
  clearable?: boolean;
  name?: string;
  /** 标记必填（仅 aria 语义；自绘控件不参与原生约束校验，校验由调用方承担） */
  required?: boolean;
}

/**
 * 把弹出层回传的字符串值解析回 options 里的原始值（number 选项返回 number）。
 * 字符串值不经映射直接回传；未命中回传 ''。
 */
export function resolveSelectValue<V extends string | number = string>(
  options: SelectOption<V>[],
  raw: string,
): V | '' {
  if (raw === '') return '';
  const hit = options.find((option) => String(option.value) === raw);
  return hit ? hit.value : '';
}

interface GroupedOptions<V extends string | number = string> {
  label: string;
  items: SelectOption<V>[];
}

type MenuRow<V extends string | number = string> =
  | { kind: 'group'; label: string }
  | { kind: 'option'; option: SelectOption<V>; index: number };

/** 菜单最大可视高度（px），实际取「此值与视口可用空间」的较小者 */
const MENU_MAX_HEIGHT = 288;
/** 每个选项的估算高度，用于首帧翻转判断（挂载后会按实测尺寸重算） */
const OPTION_HEIGHT_ESTIMATE = 32;

function groupOptions<V extends string | number = string>(options: SelectOption<V>[]): GroupedOptions<V>[] {
  const groups: GroupedOptions<V>[] = [];
  for (const option of options) {
    const label = option.optLabel ?? '';
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(option);
    else groups.push({ label, items: [option] });
  }
  return groups;
}

/**
 * 自绘下拉选择（Select v2）：portal 顶层挂载的自绘 listbox，替代原生 select。
 * - 视口边缘防溢出翻转 + 实测尺寸定位，不会被父容器 overflow 截断；
 * - 键盘完整可用：↑↓ 循环移动（跳过禁用项）、Home/End、Enter/Space 选择、Esc 关闭、Tab 移走焦点；
 * - aria：触发器 aria-haspopup="listbox" + aria-expanded，弹层 role="listbox" + aria-activedescendant；
 * - 支持 optLabel 分组、禁用项、清除按钮；传 name 时渲染 hidden input 保持表单序列化兼容。
 * 校验语义（required 等）由调用方配合 invalid / Field.error 自行承担。
 */
function SelectInner<V extends string | number = string>(
  {
    options,
    value,
    onChange,
    placeholder,
    size,
    invalid,
    clearable,
    className,
    name,
    id,
    disabled,
    required,
    onKeyDown,
    ...rest
  }: SelectProps<V>,
  ref: Ref<HTMLButtonElement>,
) {
  const t = useLocaleText();
  const theme = useTheme();
  const resolvedSize = size ?? theme.size ?? 'md';
  const resolvedPlaceholder = placeholder === undefined ? t('select.placeholder') : placeholder;
  const current = value === undefined || value === null ? '' : String(value);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [coords, setCoords] = useState<{ top: number; left: number; minWidth: number; maxHeight: number }>({
    top: 0,
    left: 0,
    minWidth: 0,
    maxHeight: MENU_MAX_HEIGHT,
  });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const listId = useId().replace(/[^a-zA-Z0-9-]/g, '');
  const activeOptionId = activeIdx >= 0 ? `${listId}-opt-${activeIdx}` : undefined;

  /* ---------- 扁平选项表 + 渲染行（分组标题与选项交错） ---------- */
  const flat: SelectOption<V>[] = [];
  const rows: MenuRow<V>[] = [];
  for (const group of groupOptions(options)) {
    if (group.label) rows.push({ kind: 'group', label: group.label });
    for (const item of group.items) {
      rows.push({ kind: 'option', option: item, index: flat.length });
      flat.push(item);
    }
  }
  const selectedIdx = flat.findIndex((option) => String(option.value) === current);
  const selectedLabel = selectedIdx >= 0 ? flat[selectedIdx].label : '';

  /* ---------- 定位：贴触发器下方，空间不足向上翻，钳在视口内 ---------- */
  const updatePosition = () => {
    const anchor = rootRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    // 菜单挂载后按实测尺寸算，未挂载首帧按选项数估算兜底
    const menuH = menuRef.current?.offsetHeight || Math.min(flat.length * OPTION_HEIGHT_ESTIMATE + 8, MENU_MAX_HEIGHT);
    const menuW = menuRef.current?.offsetWidth || rect.width;

    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < Math.min(menuH, MENU_MAX_HEIGHT) && spaceAbove > spaceBelow;

    const maxHeight = Math.max(120, Math.min(MENU_MAX_HEIGHT, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, menuW);
    let left = Math.min(Math.max(rect.left, 8), Math.max(8, window.innerWidth - width - 8));
    const top = openUp ? rect.top - Math.min(menuH, maxHeight) - 4 : rect.bottom + 4;

    setCoords({ top, left, minWidth: rect.width, maxHeight });
  };

  useLayoutEffect(() => {
    if (open) updatePosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length]);

  /* ---------- 开合与选择 ---------- */
  const openMenu = (): void => {
    if (disabled || options.length === 0) return;
    // 初始高亮当前选中项；未选中则落在第一个可用项
    let idx = selectedIdx;
    if (idx < 0) {
      idx = flat.findIndex((option) => !option.disabled);
    }
    setActiveIdx(idx);
    setOpen(true);
  };

  const closeMenu = (refocus = true): void => {
    setOpen(false);
    setActiveIdx(-1);
    if (refocus) btnRef.current?.focus();
  };

  const commit = (index: number): void => {
    const option = flat[index];
    if (!option || option.disabled) return;
    onChange?.(resolveSelectValue(options, String(option.value)));
    closeMenu();
  };

  const moveActive = (delta: 1 | -1): void => {
    if (flat.length === 0) return;
    let idx = activeIdx;
    // 最多绕两圈：跳过禁用项，其余循环移动
    for (let step = 0; step < flat.length * 2; step += 1) {
      idx = (idx + delta + flat.length) % flat.length;
      if (!flat[idx].disabled) {
        setActiveIdx(idx);
        return;
      }
    }
  };

  // 高亮项跟随滚动：aria-activedescendant 方案下焦点留在触发器，滚动列表容器即可
  useEffect(() => {
    if (!open || activeIdx < 0) return;
    listRef.current
      ?.querySelector(`[data-idx="${activeIdx}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx]);

  /* ---------- 打开期间的全局监听：外点关闭、滚动/重排跟随 ---------- */
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
        setActiveIdx(-1);
      }
    };
    const handleResize = (): void => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('scroll', handleResize, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('scroll', handleResize, true);
      window.removeEventListener('resize', handleResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length]);

  /* ---------- 触发器键盘：关闭态 ↓/Enter 打开，打开态导航/选择/关闭 ---------- */
  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (open) moveActive(1);
        else openMenu();
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (open) moveActive(-1);
        else openMenu();
        break;
      case 'Home':
        if (open) {
          event.preventDefault();
          const first = flat.findIndex((option) => !option.disabled);
          if (first >= 0) setActiveIdx(first);
        }
        break;
      case 'End':
        if (open) {
          event.preventDefault();
          for (let i = flat.length - 1; i >= 0; i -= 1) {
            if (!flat[i].disabled) {
              setActiveIdx(i);
              break;
            }
          }
        }
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (open) commit(activeIdx);
        else openMenu();
        break;
      case 'Escape':
        if (open) {
          event.stopPropagation();
          closeMenu();
        }
        break;
      case 'Tab':
        // 放行焦点移动，只收起弹层
        if (open) setOpen(false);
        break;
      default:
        break;
    }
  };

  const showClear = Boolean(clearable) && current !== '' && !disabled;

  return (
    <div ref={rootRef} className={cn('group relative flex items-center', className)}>
      {/* 传 name 时保持表单序列化兼容（自绘控件本身不参与提交） */}
      {name ? <input type="hidden" name={name} value={current} readOnly /> : null}
      <button
        ref={(node) => {
          btnRef.current = node;
          if (typeof ref === 'function') ref(node);
          else if (ref) (ref as RefObject<HTMLButtonElement | null>).current = node;
        }}
        type="button"
        id={id ?? (name ? fieldId(name) : undefined)}
        name={name}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? activeOptionId : undefined}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={cn(
          CONTROL_BASE,
          controlClass(resolvedSize),
          'flex cursor-pointer items-center text-left',
          resolvedSize === 'lg' ? 'pr-8' : 'pr-7',
          current === '' && 'text-ink-3',
          invalid && CONTROL_INVALID,
          open && 'border-brand ring-2 ring-brand/15',
        )}
        {...rest}
      >
        <span className="min-w-0 flex-1 truncate">{selectedLabel || (placeholder === null ? '' : resolvedPlaceholder)}</span>
      </button>

      {/* 右侧图标区：下拉箭头与清除按钮平滑切换 */}
      <div className="pointer-events-none absolute right-2 flex items-center justify-center">
        {showClear ? (
          <button
            type="button"
            aria-label={t('select.clear')}
            tabIndex={-1}
            className="pointer-events-auto rounded-full p-0.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink hidden group-hover:flex"
            onClick={(event) => {
              event.stopPropagation();
              onChange?.('');
            }}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Icon name="close" size={12} strokeWidth={2.2} />
          </button>
        ) : null}
        <Icon
          name="chevron-down"
          size={13}
          className={cn(
            'text-ink-3 transition-transform duration-150',
            open && 'rotate-180',
            showClear && 'group-hover:hidden',
          )}
        />
      </div>

      {open
        ? createPortal(
            <div
              ref={menuRef}
              style={{
                position: 'fixed',
                top: coords.top,
                left: coords.left,
                minWidth: coords.minWidth,
                /* 层级归 token（--z-popover），保证叠在 Modal(1000) 之上 */
                zIndex: 'var(--z-popover)',
              }}
              className="overflow-hidden rounded-lg border border-line bg-surface py-1 shadow-popup animate-menu-in"
            >
              <div ref={listRef} role="listbox" id={listId} style={{ maxHeight: coords.maxHeight }} className="overflow-y-auto">
                {rows.length === 0 ? (
                  <div className="px-3 py-4 text-center text-13 text-ink-3">暂无选项</div>
                ) : (
                  rows.map((row) =>
                    row.kind === 'group' ? (
                      <div
                        key={`g-${row.label}`}
                        className="whitespace-nowrap px-2.5 pb-0.5 pt-1.5 text-11 text-ink-3"
                      >
                        {row.label}
                      </div>
                    ) : (
                      (() => {
                        const { option, index } = row;
                        const selected = index === selectedIdx;
                        const active = index === activeIdx;
                        return (
                          <button
                            key={String(option.value)}
                            type="button"
                            role="option"
                            data-idx={index}
                            id={`${listId}-opt-${index}`}
                            aria-selected={selected}
                            aria-disabled={option.disabled || undefined}
                            disabled={option.disabled}
                            onMouseEnter={() => !option.disabled && setActiveIdx(index)}
                            onClick={() => commit(index)}
                            className={cn(
                              'flex w-full items-center justify-between gap-2 whitespace-nowrap px-2.5 py-1.5 text-left text-13 transition-colors',
                              'disabled:cursor-not-allowed disabled:opacity-50',
                              active ? 'bg-hover text-ink' : 'text-ink-2 hover:text-ink',
                              selected && 'font-medium text-ink-brand',
                            )}
                          >
                            <span className="min-w-0 flex-1 truncate">{option.label}</span>
                            {selected ? <Icon name="check" size={13} className="shrink-0 text-ink-brand" /> : null}
                          </button>
                        );
                      })()
                    ),
                  )
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/** forwardRef 包装，保留泛型签名 */
export const Select = forwardRef(SelectInner) as <V extends string | number = string>(
  props: SelectProps<V> & { ref?: Ref<HTMLButtonElement> },
) => ReactNode;
