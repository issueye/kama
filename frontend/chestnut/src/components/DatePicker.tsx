import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { Button } from './Button';
import { CONTROL_BASE, controlClass, CONTROL_INVALID, type ControlSize } from './internal';
import { fieldId } from './Field';
import { localeText, useLocaleText } from '../locale';

export interface DatePreset {
  label: string;
  value: string | [string, string] | (() => string | [string, string]);
}

export interface DatePickerProps {
  /** 单日期模式下的受控值 'YYYY-MM-DD' */
  value?: string;
  onChange?: (date: string) => void;
  /** 开启日期范围选择模式 */
  range?: boolean;
  /** 范围模式下的受控值 ['YYYY-MM-DD', 'YYYY-MM-DD'] */
  rangeValue?: [string, string];
  onRangeChange?: (dates: [string, string]) => void;
  placeholder?: string;
  size?: ControlSize;
  invalid?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  /**
   * 开启时分选择（仅单日期模式）：值格式随之变为 'YYYY-MM-DD HH:mm'。
   * 面板底部出现「时 / 分」两列滚动选择 + 「现在 / 确定」页脚，且点选日期后不自动收起，
   * 便于连续调整时分。**范围模式（range）暂不支持时分**，此时该属性被忽略。
   */
  showTime?: boolean;
  /** 分钟步进（1 / 5 / 10 / 15 / 30…），仅在 showTime 下生效，默认 1 */
  minuteStep?: number;
  /** 限制最小可选日期 'YYYY-MM-DD' */
  minDate?: string;
  /** 限制最大可选日期 'YYYY-MM-DD' */
  maxDate?: string;
  /** 自定义禁用判断 */
  disabledDate?: (date: Date) => boolean;
  /** 快捷预设列表 */
  presets?: DatePreset[];
  name?: string;
  id?: string;
  className?: string;
}

/** 格式化 Date 为 YYYY-MM-DD */
export function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 解析 YYYY-MM-DD 字符串 */
export function parseDate(s?: string | null): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 格式化 Date 为 YYYY-MM-DD HH:mm（showTime 模式下的值格式） */
export function formatDateTime(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${formatDate(d)} ${hh}:${mm}`;
}

/**
 * 解析 'YYYY-MM-DD'、'YYYY-MM-DD HH:mm' 或 'YYYY-MM-DDTHH:mm'（宽松接受 T 分隔，
 * 便于与 RFC3339 / `datetime-local` 的值互通）。缺时分按 00:00 处理，非法返回 null。
 */
export function parseDateTime(s?: string | null): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(s.trim());
  if (!m) return null;
  const date = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    m[4] ? Number(m[4]) : 0,
    m[5] ? Number(m[5]) : 0,
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 取某值的时分（无值 / 非法时回落到当前时刻，保证面板有可编辑的初值） */
function timePartsOf(raw?: string): { hh: number; mm: number } {
  const d = parseDateTime(raw);
  if (d) return { hh: d.getHours(), mm: d.getMinutes() };
  const now = new Date();
  return { hh: now.getHours(), mm: now.getMinutes() };
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

const HOURS = Array.from({ length: 24 }, (_, i) => i);

/** 分钟候选：按步进生成，步进收敛到 [1, 30] 且能被 60 整除的常见档 */
function minuteCandidates(step: number): number[] {
  const s = [1, 2, 5, 10, 15, 20, 30].includes(step) ? step : 1;
  return Array.from({ length: Math.ceil(60 / s) }, (_, i) => i * s);
}

// 预设与星期名随语言变化，因此在渲染期经 locale 取词构造，不做模块级常量。
// withTime = true 时预设带「当前时刻」，否则只到日期（与值格式一致）。
const defaultSinglePresets = (withTime = false): DatePreset[] => [
  {
    label: localeText('datePicker.today'),
    value: () => (withTime ? formatDateTime(new Date()) : formatDate(new Date())),
  },
  {
    label: localeText('datePicker.yesterday'),
    value: () => {
      const d = new Date();
      d.setDate(d.getDate() - 1);
      return withTime ? formatDateTime(d) : formatDate(d);
    },
  },
];

const defaultRangePresets = (): DatePreset[] => [
  {
    label: localeText('datePicker.todayShort'),
    value: () => {
      const today = formatDate(new Date());
      return [today, today];
    },
  },
  {
    label: localeText('datePicker.last7Days'),
    value: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 6);
      return [formatDate(start), formatDate(end)];
    },
  },
  {
    label: localeText('datePicker.last30Days'),
    value: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 29);
      return [formatDate(start), formatDate(end)];
    },
  },
  {
    label: localeText('datePicker.thisMonth'),
    value: () => {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return [formatDate(start), formatDate(end)];
    },
  },
];

/**
 * 日期 / 日期范围选择器（DatePicker）：
 * - 纯原生无第三方依赖（无 moment/dayjs，超轻量）；
 * - 支持单日期与日期范围（range）两用；
 * - 快捷预设（今日、近7天、近30天、本月）；
 * - Portal 顶层挂载，视口防溢出翻转；
 * - 设计 Token 驱动，明暗模式自适应。
 */
export function DatePicker({
  value,
  onChange,
  range = false,
  rangeValue,
  onRangeChange,
  placeholder,
  size,
  invalid,
  disabled,
  clearable = true,
  showTime = false,
  minuteStep = 1,
  minDate,
  maxDate,
  disabledDate,
  presets,
  name,
  id,
  className,
}: DatePickerProps) {
  const t = useLocaleText();
  const theme = useTheme();
  const resolvedSize = size ?? theme.size ?? 'md';
  const [open, setOpen] = useState(false);
  // 时分只在单日期模式下有意义；范围模式暂不支持，此时忽略 showTime
  const withTime = Boolean(showTime) && !range;
  const minutes = minuteCandidates(minuteStep);
  const defaultYearMonth = (): { year: number; month: number } => {
    const base = range ? parseDateTime(rangeValue?.[0]) : parseDateTime(value);
    const d = base || new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  };

  const [panelDate, setPanelDate] = useState(defaultYearMonth);
  // 范围选择暂存第一个点
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const hourListRef = useRef<HTMLDivElement | null>(null);
  const minuteListRef = useRef<HTMLDivElement | null>(null);

  const defaultPlaceholder = range
    ? t('datePicker.rangePlaceholder')
    : withTime
      ? t('datePicker.placeholderDateTime')
      : t('datePicker.placeholder');
  const effectivePresets = presets || (range ? defaultRangePresets() : defaultSinglePresets(withTime));

  // showTime 下当前编辑的时分（无值回落到当前时刻）
  const { hh: curHour, mm: curMin } = timePartsOf(value);

  // 每次展开把「时 / 分」两列滚动到选中项，避免默认停在 00 需手动长滚
  const scrolledForOpen = useRef(false);
  useEffect(() => {
    if (!open) {
      scrolledForOpen.current = false;
      return;
    }
    if (scrolledForOpen.current || !withTime) return;
    scrolledForOpen.current = true;
    for (const el of [hourListRef.current, minuteListRef.current]) {
      el?.querySelector<HTMLElement>('[data-selected="true"]')?.scrollIntoView({ block: 'center' });
    }
  }, [open, withTime, curHour, curMin]);

  const updatePosition = (): void => {
    const anchor = rootRef.current;
    if (!anchor) return;

    const rect = anchor.getBoundingClientRect();
    const menuW = menuRef.current?.offsetWidth || (range ? 340 : 280);
    const menuH = menuRef.current?.offsetHeight || 320;

    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < menuH && spaceAbove > spaceBelow;

    const left = Math.min(Math.max(rect.left, 8), Math.max(8, window.innerWidth - menuW - 8));
    const top = openUp ? rect.top - menuH - 4 : rect.bottom + 4;

    setCoords({ top, left });
  };

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, panelDate]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent): void => {
      const target = e.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
        setRangeStart(null);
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
  }, [open]);

  // 计算当月 42 个网格日期
  const generateMonthDays = () => {
    const { year, month } = panelDate;
    const firstDay = new Date(year, month, 1);
    const dayOfWeek = (firstDay.getDay() + 6) % 7; // 周一为 0

    const days: Array<{ dateStr: string; dayNum: number; isCurrentMonth: boolean; rawDate: Date }> = [];

    // 上月补充
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = dayOfWeek - 1; i >= 0; i -= 1) {
      const d = new Date(year, month - 1, prevMonthLastDay - i);
      days.push({ dateStr: formatDate(d), dayNum: d.getDate(), isCurrentMonth: false, rawDate: d });
    }

    // 当月
    const currentMonthDays = new Date(year, month + 1, 0).getDate();
    for (let i = 1; i <= currentMonthDays; i += 1) {
      const d = new Date(year, month, i);
      days.push({ dateStr: formatDate(d), dayNum: i, isCurrentMonth: true, rawDate: d });
    }

    // 下月补充凑满 42 格
    const rest = 42 - days.length;
    for (let i = 1; i <= rest; i += 1) {
      const d = new Date(year, month + 1, i);
      days.push({ dateStr: formatDate(d), dayNum: i, isCurrentMonth: false, rawDate: d });
    }

    return days;
  };

  const isDateDisabled = (rawDate: Date, dateStr: string): boolean => {
    if (minDate && dateStr < minDate) return true;
    if (maxDate && dateStr > maxDate) return true;
    if (disabledDate && disabledDate(rawDate)) return true;
    return false;
  };

  const handleDateClick = (dateStr: string) => {
    if (!range) {
      if (withTime) {
        // 保留已有时分（无值则取当前时刻），面板不收起，便于接着调时分
        const { hh, mm } = timePartsOf(value);
        onChange?.(`${dateStr} ${pad2(hh)}:${pad2(mm)}`);
        return;
      }
      onChange?.(dateStr);
      setOpen(false);
      return;
    }

    // 范围模式
    if (!rangeStart) {
      setRangeStart(dateStr);
    } else {
      let start = rangeStart;
      let end = dateStr;
      if (start > end) {
        [start, end] = [end, start];
      }
      onRangeChange?.([start, end]);
      setRangeStart(null);
      setOpen(false);
    }
  };

  const applyPreset = (preset: DatePreset) => {
    const raw = typeof preset.value === 'function' ? preset.value() : preset.value;
    if (range) {
      if (Array.isArray(raw)) {
        onRangeChange?.(raw);
        setRangeStart(null);
        setOpen(false);
      }
    } else {
      if (typeof raw === 'string') {
        onChange?.(raw);
        setOpen(false);
      }
    }
  };

  const clear = () => {
    if (range) {
      onRangeChange?.(['', '']);
      setRangeStart(null);
    } else {
      onChange?.('');
    }
  };

  /** 设定时分：日期部分保持不变（尚无日期时按今天），与已有值拼成 'YYYY-MM-DD HH:mm' */
  const setTimeOfDay = (hh: number, mm: number) => {
    const base = parseDateTime(value) || new Date();
    onChange?.(`${formatDate(base)} ${pad2(hh)}:${pad2(mm)}`);
  };

  /** 「现在」：日期与时分都取当前时刻 */
  const setNow = () => {
    onChange?.(formatDateTime(new Date()));
  };

  const hasValue = range ? Boolean(rangeValue?.[0] && rangeValue?.[1]) : Boolean(value);
  const showClear = Boolean(clearable) && hasValue && !disabled;

  const displayText = range
    ? rangeValue?.[0] && rangeValue?.[1]
      ? `${rangeValue[0]} ~ ${rangeValue[1]}`
      : ''
    : value || '';

  // 日期格子只按「日」比对选中态：showTime 下 value 含时分，须先剥掉时分部分
  const selectedDate = withTime
    ? (() => {
        const d = parseDateTime(value);
        return d ? formatDate(d) : '';
      })()
    : value;

  const todayStr = formatDate(new Date());

  return (
    <div ref={rootRef} className={cn('group relative flex items-center', className)}>
      {name ? <input type="hidden" name={name} value={displayText} readOnly /> : null}

      <button
        ref={triggerRef}
        type="button"
        id={id ?? (name ? fieldId(name) : undefined)}
        disabled={disabled}
        onClick={() => {
          if (!open) {
            setPanelDate(defaultYearMonth());
            setRangeStart(null);
          }
          setOpen(!open);
        }}
        className={cn(
          CONTROL_BASE,
          controlClass(resolvedSize),
          'flex cursor-pointer items-center text-left',
          resolvedSize === 'lg' ? 'pr-8 pl-8' : 'pr-7 pl-7',
          !displayText && 'text-ink-3',
          invalid && CONTROL_INVALID,
          open && 'border-brand ring-2 ring-brand/15',
        )}
      >
        <span className="min-w-0 flex-1 truncate">{displayText || placeholder || defaultPlaceholder}</span>
      </button>

      {/* 左侧日历图标 */}
      <Icon
        name="calendar"
        size={14}
        className="pointer-events-none absolute left-2 text-ink-3"
      />

      {/* 右侧下拉箭头与清空按钮 */}
      <div className="pointer-events-none absolute right-2 flex items-center justify-center">
        {showClear ? (
          <button
            type="button"
            aria-label={t('datePicker.clear')}
            tabIndex={-1}
            className="pointer-events-auto rounded-full p-0.5 text-ink-3 transition-colors hover:bg-hover hover:text-ink hidden group-hover:flex"
            onClick={(e) => {
              e.stopPropagation();
              clear();
            }}
            onMouseDown={(e) => e.preventDefault()}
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
                zIndex: 'var(--z-popover)',
              }}
              onMouseDown={(e) => e.stopPropagation()}
              className="flex overflow-hidden rounded-xl border border-line bg-surface shadow-popup animate-menu-in"
            >
              {/* 预设侧边栏 */}
              {effectivePresets.length > 0 ? (
                <div className="flex flex-col border-r border-line bg-sunken/40 p-2 min-w-[90px]">
                  <span className="px-2 py-1 text-10 font-semibold text-ink-3">快捷预设</span>
                  {effectivePresets.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="rounded px-2 py-1 text-left text-12 text-ink-2 hover:bg-hover hover:text-ink transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {/* 日历面板 */}
              <div className="p-3">
                {/* 头部：年月与翻页导航 */}
                <div className="flex items-center justify-between pb-2 border-b border-line/60">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={t('datePicker.prevYear')}
                      onClick={() => setPanelDate((p) => ({ ...p, year: p.year - 1 }))}
                      className="rounded p-1 text-ink-3 hover:bg-hover hover:text-ink transition-colors"
                    >
                      <span className="font-mono text-12">«</span>
                    </button>
                    <button
                      type="button"
                      aria-label={t('datePicker.prevMonth')}
                      onClick={() =>
                        setPanelDate((p) => {
                          const m = p.month - 1;
                          return m < 0 ? { year: p.year - 1, month: 11 } : { ...p, month: m };
                        })
                      }
                      className="rounded p-1 text-ink-3 hover:bg-hover hover:text-ink transition-colors"
                    >
                      <Icon name="chevron-left" size={12} />
                    </button>
                  </div>

                  <span className="text-13 font-semibold text-ink">
                    {t('datePicker.monthTitle', { year: panelDate.year, month: panelDate.month + 1 })}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={t('datePicker.nextMonth')}
                      onClick={() =>
                        setPanelDate((p) => {
                          const m = p.month + 1;
                          return m > 11 ? { year: p.year + 1, month: 0 } : { ...p, month: m };
                        })
                      }
                      className="rounded p-1 text-ink-3 hover:bg-hover hover:text-ink transition-colors"
                    >
                      <Icon name="chevron-right" size={12} />
                    </button>
                    <button
                      type="button"
                      aria-label={t('datePicker.nextYear')}
                      onClick={() => setPanelDate((p) => ({ ...p, year: p.year + 1 }))}
                      className="rounded p-1 text-ink-3 hover:bg-hover hover:text-ink transition-colors"
                    >
                      <span className="font-mono text-12">»</span>
                    </button>
                  </div>
                </div>

                {/* 星期表头 */}
                <div className="grid grid-cols-7 gap-1 pt-2 text-center text-11 font-medium text-ink-3">
                  {Array.from({ length: 7 }, (_, i) => i + 1).map((w) => (
                    <span key={w} className="h-6 leading-6">
                      {t(`datePicker.weekday.${w}`)}
                    </span>
                  ))}
                </div>

                {/* 日期格子 6x7 */}
                <div className="grid grid-cols-7 gap-1 pt-1">
                  {generateMonthDays().map((cell) => {
                    const disabledCell = isDateDisabled(cell.rawDate, cell.dateStr);
                    const isToday = cell.dateStr === todayStr;

                    // 选中状态判断
                    let isSelected = false;
                    let isInRange = false;

                    if (!range) {
                      isSelected = cell.dateStr === selectedDate;
                    } else {
                      const curStart = rangeStart || rangeValue?.[0];
                      const curEnd = rangeStart ? hoverDate : rangeValue?.[1];

                      if (curStart && cell.dateStr === curStart) isSelected = true;
                      if (curEnd && cell.dateStr === curEnd) isSelected = true;

                      if (curStart && curEnd) {
                        const [s, e] = curStart < curEnd ? [curStart, curEnd] : [curEnd, curStart];
                        if (cell.dateStr >= s && cell.dateStr <= e) {
                          isInRange = true;
                        }
                      }
                    }

                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        disabled={disabledCell}
                        onClick={() => handleDateClick(cell.dateStr)}
                        onMouseEnter={() => {
                          if (range && rangeStart) setHoverDate(cell.dateStr);
                        }}
                        className={cn(
                          'relative flex size-7 items-center justify-center rounded text-12 transition-colors',
                          !cell.isCurrentMonth && 'text-ink-3 opacity-40',
                          disabledCell && 'cursor-not-allowed opacity-30 line-through',
                          !disabledCell && !isSelected && 'hover:bg-hover text-ink',
                          isInRange && !isSelected && 'bg-brand-subtle text-ink-brand rounded-none',
                          isSelected && 'bg-brand font-medium text-brand-fg shadow-sm',
                          isToday && !isSelected && 'ring-1 ring-brand/50 font-medium text-ink-brand',
                        )}
                      >
                        {cell.dayNum}
                      </button>
                    );
                  })}
                </div>

                {/* 时分选择（showTime · 仅单日期模式）：时 / 分两列滚动，点选即时生效 */}
                {withTime ? (
                  <>
                    <div className="mt-2 border-t border-line/60 pt-2">
                      <div className="mx-auto grid w-44 grid-cols-2 gap-1 pb-1 text-center text-10 font-semibold text-ink-3">
                        <span>{t('datePicker.hour')}</span>
                        <span>{t('datePicker.minute')}</span>
                      </div>
                      <div className="mx-auto grid w-44 grid-cols-2 gap-1">
                        <div
                          ref={hourListRef}
                          role="listbox"
                          aria-label={t('datePicker.hour')}
                          className="h-[132px] overflow-y-auto rounded border border-line"
                        >
                          {HOURS.map((h) => (
                            <button
                              key={h}
                              type="button"
                              role="option"
                              aria-selected={h === curHour}
                              data-selected={h === curHour}
                              onClick={() => setTimeOfDay(h, curMin)}
                              className={cn(
                                'block w-full cursor-pointer py-1 text-center text-12 tabular-nums transition-colors',
                                h === curHour
                                  ? 'bg-brand font-medium text-brand-fg'
                                  : 'text-ink hover:bg-hover',
                              )}
                            >
                              {pad2(h)}
                            </button>
                          ))}
                        </div>
                        <div
                          ref={minuteListRef}
                          role="listbox"
                          aria-label={t('datePicker.minute')}
                          className="h-[132px] overflow-y-auto rounded border border-line"
                        >
                          {minutes.map((m) => (
                            <button
                              key={m}
                              type="button"
                              role="option"
                              aria-selected={m === curMin}
                              data-selected={m === curMin}
                              onClick={() => setTimeOfDay(curHour, m)}
                              className={cn(
                                'block w-full cursor-pointer py-1 text-center text-12 tabular-nums transition-colors',
                                m === curMin
                                  ? 'bg-brand font-medium text-brand-fg'
                                  : 'text-ink hover:bg-hover',
                              )}
                            >
                              {pad2(m)}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* 页脚：现在 / 确定（值已即时生效，确定仅收起面板） */}
                    <div className="mt-2 flex items-center justify-end gap-2 border-t border-line/60 pt-2">
                      <button
                        type="button"
                        onClick={setNow}
                        className="cursor-pointer rounded px-2 py-1 text-12 text-ink-2 transition-colors hover:bg-hover hover:text-ink"
                      >
                        {t('datePicker.now')}
                      </button>
                      <Button variant="primary" size="sm" onClick={() => setOpen(false)}>
                        {t('common.ok')}
                      </Button>
                    </div>
                  </>
                ) : null}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
