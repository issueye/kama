/**
 * 统一颜色选择组件（M35 引入，M41 交互重做为弹层式取色器）：
 * 触发器 = 色块（棋盘格透出透明度）+ 下拉箭头；弹层 = 饱和度/明度渐变区（SV）
 * + 垂直色相条（H）+ 透明度条（棋盘格打底）+ rgba/hex 文本输入 + 清空/确定。
 * - 存储格式不变：不透明 `#RRGGBB`；带透明度 `#RRGGBBAA`（ECharts/zrender 与 CSS 均支持）；
 * - `transparent` 与空值表示"未设置/默认"；弹层打开时基于 defaultValue 或科技青兜底；
 * - 拖动实时 onChange（历史栈 500ms 语义合并窗口吸收高频提交）；确定/外部点击/Esc 关闭；
 * - 提供 withAlpha 工具函数，防止拼接色值产生 10 位非法 hex。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { useLocaleText } from '../locale';

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  /** 0-255 */
  alpha: number;
  /** 'transparent' / 空值等未设置形态 */
  unset: boolean;
}

const UNSET_COLOR: RgbaColor = { r: 0, g: 0, b: 0, alpha: 255, unset: true };

/** 解析色值：支持 #RGB/#RGBA/#RRGGBB/#RRGGBBAA、rgb()/rgba()、'transparent'、空值 */
export function parseColor(raw: string | undefined | null): RgbaColor {
  if (raw === undefined || raw === null) return UNSET_COLOR;
  const s = raw.trim().toLowerCase();
  if (s === '' || s === 'transparent' || s === 'none') return { ...UNSET_COLOR, alpha: 0 };

  // 1. rgb(r, g, b) 或 rgba(r, g, b, a) 或 rgb(r g b / a)
  const rgbaMatch = s.match(/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)(?:\s*[,/]\s*([\d.%]+))?\s*\)$/);
  if (rgbaMatch && rgbaMatch[1] && rgbaMatch[2] && rgbaMatch[3]) {
    const r = Math.max(0, Math.min(255, Math.round(parseFloat(rgbaMatch[1]))));
    const g = Math.max(0, Math.min(255, Math.round(parseFloat(rgbaMatch[2]))));
    const b = Math.max(0, Math.min(255, Math.round(parseFloat(rgbaMatch[3]))));
    let alpha = 255;
    if (rgbaMatch[4] !== undefined) {
      const aStr = rgbaMatch[4].trim();
      if (aStr.endsWith('%')) {
        alpha = Math.max(0, Math.min(255, Math.round((parseFloat(aStr) / 100) * 255)));
      } else {
        const aNum = parseFloat(aStr);
        alpha = Math.max(0, Math.min(255, Math.round(aNum <= 1 ? aNum * 255 : aNum)));
      }
    }
    return { r, g, b, alpha, unset: false };
  }

  // 2. 十六进制 hex
  const hex = s.startsWith('#') ? s.slice(1) : s;
  const expand = (c: string): number => parseInt(c + c, 16);
  if (/^[0-9a-f]{3}$/.test(hex)) {
    return { r: expand(hex.charAt(0)), g: expand(hex.charAt(1)), b: expand(hex.charAt(2)), alpha: 255, unset: false };
  }
  if (/^[0-9a-f]{4}$/.test(hex)) {
    return { r: expand(hex.charAt(0)), g: expand(hex.charAt(1)), b: expand(hex.charAt(2)), alpha: expand(hex.charAt(3)), unset: false };
  }
  if (/^[0-9a-f]{6}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      alpha: 255,
      unset: false,
    };
  }
  if (/^[0-9a-f]{8}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      alpha: parseInt(hex.slice(6, 8), 16),
      unset: false,
    };
  }
  return UNSET_COLOR;
}

export const byte = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** 序列化：不透明输出 #RRGGBB；带透明度输出 #RRGGBBAA；unset 输出 'transparent' */
export function formatColor(c: RgbaColor): string {
  if (c.unset) return 'transparent';
  const rgb = `#${byte(c.r)}${byte(c.g)}${byte(c.b)}`;
  return c.alpha >= 255 ? rgb : `${rgb}${byte(c.alpha)}`;
}

/** HSV 色彩空间（弹层取色器的工作空间）：h 0-360，s/v 0-1 */
export interface HsvColor {
  h: number;
  s: number;
  v: number;
}

/** RGB → HSV：黑色（r=g=b=0）约定回落 h=0，避免 NaN 传播 */
export function rgbToHsv(r: number, g: number, b: number): HsvColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** HSV → RGB（h 越界取模归一，s/v 钳制到 0-1，四舍五入到字节） */
export function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const hh = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(1, s));
  const vn = Math.max(0, Math.min(1, v));
  const c = vn * sn;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vn - c;
  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hh < 60) [rn, gn, bn] = [c, x, 0];
  else if (hh < 120) [rn, gn, bn] = [x, c, 0];
  else if (hh < 180) [rn, gn, bn] = [0, c, x];
  else if (hh < 240) [rn, gn, bn] = [0, x, c];
  else if (hh < 300) [rn, gn, bn] = [x, 0, c];
  else [rn, gn, bn] = [c, 0, x];
  return {
    r: Math.round((rn + m) * 255),
    g: Math.round((gn + m) * 255),
    b: Math.round((bn + m) * 255),
  };
}

/** 弹层文本框展示格式（参考主流设计工具）：rgba(r, g, b, a)，a 保留两位小数 */
export function toRgbaText(r: number, g: number, b: number, alphaByte: number): string {
  const a = Math.round((alphaByte / 255) * 100) / 100;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** 给色值安全赋予指定透明度后缀（如 '66'/'40'），自动截断已有的 8 位 hex 透明度段，避免产生 10 位非法 hex */
export function withAlpha(color: string | undefined | null, alphaHex = 'ff'): string {
  if (!color) return 'transparent';
  const c = color.trim();
  if (c.startsWith('#')) {
    const base = c.length === 9 ? c.slice(0, 7) : c.length === 5 ? c.slice(0, 4) : c;
    return `${base}${alphaHex}`;
  }
  const parsed = parseColor(c);
  if (parsed.unset) return c;
  const hexVal = parseInt(alphaHex, 16);
  return formatColor({ ...parsed, alpha: Number.isNaN(hexVal) ? 255 : hexVal });
}

export interface ColorInputProps {
  /** 当前色值：#RRGGBB / #RRGGBBAA / 'transparent' / 空值=默认 */
  value?: string;
  onChange: (v: string) => void;
  /** 重置目标值；缺省回落空值（由组件 normalize 兜底默认色） */
  defaultValue?: string;
  /** 显示透明度条（默认 true） */
  showAlpha?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

const checkerStyle: CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #94a3b866 25%, transparent 25%, transparent 75%, #94a3b866 75%), linear-gradient(45deg, #94a3b866 25%, transparent 25%, transparent 75%, #94a3b866 75%)',
  backgroundSize: '8px 8px',
  backgroundPosition: '0 0, 4px 4px',
};

/** 弹层尺寸常量：定位翻转与视口钳制用 */
const PANEL_W = 248;
const PANEL_H = 236;

/** 工作色（HSV + alpha 字节）：弹层内三根条与文本框的共同状态源 */
interface WorkingColor {
  h: number;
  s: number;
  v: number;
  a: number;
}

export function ColorInput({
  value,
  onChange,
  defaultValue,
  showAlpha = true,
  disabled,
  className,
  ariaLabel,
}: ColorInputProps) {
  const t = useLocaleText();
  const parsed = parseColor(value);
  const defaultParsed = parseColor(defaultValue);

  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState<WorkingColor>({ h: 187, s: 0.65, v: 0.88, a: 255 });
  const [draft, setDraft] = useState('');
  const [pos, setPos] = useState({ left: 0, top: 0 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const svRef = useRef<HTMLDivElement | null>(null);
  const hueRef = useRef<HTMLDivElement | null>(null);
  const alphaRef = useRef<HTMLDivElement | null>(null);
  // 工作色镜像：指针拖动是高频连续事件，从 ref 取最新值避免闭包旧态；副作用不进 setState updater
  const workingRef = useRef<WorkingColor>(working);
  workingRef.current = working;

  /** 有效基准色：当前值 → defaultValue → 科技青兜底（与 M35 兜底一致） */
  const effectiveBase: RgbaColor = !parsed.unset
    ? parsed
    : !defaultParsed.unset
      ? defaultParsed
      : { r: 0x4d, g: 0xd0, b: 0xe1, alpha: 255, unset: false };

  const workingRgb = hsvToRgb(working.h, working.s, working.v);

  /** 由 HSV 工作色提交存储格式（#RRGGBB[AA]），高频拖动由历史栈语义合并吸收 */
  /** 由 HSV 工作色提交存储格式（#RRGGBB[AA]），高频拖动由历史栈语义合并吸收；同步 draft 文本，避免关闭时 commitDraft 用旧文本回滚拖拽结果 */
  const emitWorking = useCallback(
    (next: WorkingColor): void => {
      const rgb = hsvToRgb(next.h, next.s, next.v);
      const alpha = showAlpha ? next.a : 255;
      setDraft(toRgbaText(rgb.r, rgb.g, rgb.b, alpha));
      onChange(formatColor({ r: rgb.r, g: rgb.g, b: rgb.b, alpha, unset: false }));
    },
    [onChange, showAlpha],
  );

  const applyWorking = useCallback(
    (patch: Partial<WorkingColor>): void => {
      const next = { ...workingRef.current, ...patch };
      workingRef.current = next;
      setWorking(next);
      emitWorking(next);
    },
    [emitWorking],
  );

  /** 依据触发器当前矩形计算面板位置：横向钳制在视口内，纵向放不下则翻转到上方 */
  const positionPanel = useCallback((): void => {
    const anchor = triggerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    // 面板已挂载时用实测高度做翻转判断，否则用估值 PANEL_H
    const h = panelRef.current?.getBoundingClientRect().height || PANEL_H;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - PANEL_W - 8));
    let top = rect.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 6);
    setPos({ left, top });
  }, []);

  /** 打开弹层：以生效基准色初始化工作色与文本框，并计算视口内的弹出位置 */
  const openPanel = (): void => {
    if (disabled) return;
    const base = effectiveBase;
    const hsv = rgbToHsv(base.r, base.g, base.b);
    const init: WorkingColor = { h: hsv.h, s: hsv.s, v: hsv.v, a: base.alpha };
    workingRef.current = init;
    setWorking(init);
    setDraft(toRgbaText(base.r, base.g, base.b, base.alpha));
    positionPanel();
    setOpen(true);
  };

  const closePanel = useCallback((): void => {
    setOpen(false);
  }, []);

  // 打开期间：外部 pointerdown / Esc 关闭；滚动或缩放时跟随触发器重新定位（不关闭，避免误闪退）
  useEffect(() => {
    if (!open) return;
    const onDocPointerDown = (e: PointerEvent): void => {
      const t = e.target as Node | null;
      if (panelRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onReposition = (): void => positionPanel();
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
    };
  }, [open, positionPanel]);

  // 面板挂载后用实测高度补算一次定位（首次翻转用的是估值 PANEL_H）；
  // 文本框聚焦用 preventScroll，避免 scrollIntoView 触发滚动导致面板被判定"点外"或位移闪烁
  useLayoutEffect(() => {
    if (!open) return;
    positionPanel();
    inputRef.current?.focus({ preventScroll: true });
  }, [open, positionPanel]);

  /**
   * 条形控件通用指针交互：pointerdown 捕获后拖动持续生效，up 释放。
   * apply 入参为 0-1 的横向/纵向归一化位置。
   */
  const barPointerHandler = (
    ref: React.RefObject<HTMLElement | null>,
    axis: 'x' | 'y',
    apply: (t: number) => void,
  ) => {
    return {
      onPointerDown: (e: ReactPointerEvent<HTMLElement>): void => {
        e.preventDefault();
        const el = ref.current;
        if (!el) return;
        el.setPointerCapture(e.pointerId);
        apply(axisPos(el, axis, e));
      },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>): void => {
        const el = ref.current;
        if (!el || !el.hasPointerCapture(e.pointerId)) return;
        apply(axisPos(el, axis, e));
      },
      onPointerUp: (e: ReactPointerEvent<HTMLElement>): void => {
        ref.current?.releasePointerCapture(e.pointerId);
      },
    };
  };

  function axisPos(el: HTMLElement, axis: 'x' | 'y', e: ReactPointerEvent<HTMLElement>): number {
    const rect = el.getBoundingClientRect();
    const t = axis === 'x' ? (e.clientX - rect.left) / rect.width : (e.clientY - rect.top) / rect.height;
    return clamp01(t);
  }

  /** SV 区：x=饱和度，y=明度（上亮下暗） */
  const svAreaHandlers = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>): void => {
      e.preventDefault();
      const el = svRef.current;
      if (!el) return;
      el.setPointerCapture(e.pointerId);
      const t = { x: axisPos(el, 'x', e), y: axisPos(el, 'y', e) };
      applySv(t.x, t.y);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>): void => {
      const el = svRef.current;
      if (!el || !el.hasPointerCapture(e.pointerId)) return;
      const t = { x: axisPos(el, 'x', e), y: axisPos(el, 'y', e) };
      applySv(t.x, t.y);
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>): void => {
      svRef.current?.releasePointerCapture(e.pointerId);
    },
  };

  const applySv = (sx: number, sy: number): void => {
    applyWorking({ s: sx, v: 1 - sy });
  };

  const hueHandlers = barPointerHandler(hueRef, 'y', (t) => {
    applyWorking({ h: t * 360 });
  });

  const alphaHandlers = barPointerHandler(alphaRef, 'x', (t) => {
    applyWorking({ a: Math.round(t * 255) });
  });

  /** 手输 rgba()/hex 提交：合法则同步工作色并规范化输出，非法回退；空串 = 回默认值 */
  const commitDraft = (): void => {
    const t = draft.trim();
    if (t === '') {
      onChange(defaultValue ?? '');
      const base = !defaultParsed.unset ? defaultParsed : { r: 0x4d, g: 0xd0, b: 0xe1, alpha: 255, unset: false };
      const hsv = rgbToHsv(base.r, base.g, base.b);
      const init: WorkingColor = { h: hsv.h, s: hsv.s, v: hsv.v, a: base.alpha };
      workingRef.current = init;
      setWorking(init);
      setDraft(toRgbaText(base.r, base.g, base.b, base.alpha));
      return;
    }
    const p = parseColor(t);
    if (p.unset) {
      if (t.toLowerCase() === 'transparent' || t.toLowerCase() === 'none') {
        onChange('transparent');
        closePanel();
        return;
      }
      setDraft(toRgbaText(workingRgb.r, workingRgb.g, workingRgb.b, working.a));
      return;
    }
    const hsv = rgbToHsv(p.r, p.g, p.b);
    const next: WorkingColor = { h: hsv.h, s: hsv.s, v: hsv.v, a: p.alpha };
    workingRef.current = next;
    setWorking(next);
    emitWorking(next);
  };

  /** 清空 = 回到 defaultValue（无默认值即清空为 transparent），工作色同步重置，避免确定时把旧色再提交回去 */
  const clear = (): void => {
    onChange(defaultValue ?? '');
    const base = !defaultParsed.unset
      ? defaultParsed
      : { r: 0x4d, g: 0xd0, b: 0xe1, alpha: 255, unset: false };
    const hsv = rgbToHsv(base.r, base.g, base.b);
    const init: WorkingColor = { h: hsv.h, s: hsv.s, v: hsv.v, a: base.alpha };
    workingRef.current = init;
    setWorking(init);
    setDraft(toRgbaText(base.r, base.g, base.b, base.alpha));
  };

  const previewStyle: CSSProperties = parsed.unset
    ? {
        ...checkerStyle,
        backgroundColor: !defaultParsed.unset
          ? `rgba(${defaultParsed.r}, ${defaultParsed.g}, ${defaultParsed.b}, ${(defaultParsed.alpha / 255).toFixed(3)})`
          : undefined,
      }
    : {
        ...checkerStyle,
        backgroundColor: `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${(parsed.alpha / 255).toFixed(3)})`,
      };

  const hueRgb = hsvToRgb(working.h, 1, 1);
  const svBg: CSSProperties = {
    backgroundColor: `rgb(${hueRgb.r}, ${hueRgb.g}, ${hueRgb.b})`,
    backgroundImage:
      'linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, rgba(255,255,255,0))',
  };
  const alphaBarStyle: CSSProperties = {
    ...checkerStyle,
    backgroundImage: `linear-gradient(to right, rgba(${workingRgb.r}, ${workingRgb.g}, ${workingRgb.b}, 0), rgb(${workingRgb.r}, ${workingRgb.g}, ${workingRgb.b}))`,
  };

  const handleDot = (style: CSSProperties): CSSProperties => ({
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: '9999px',
    border: '2px solid #fff',
    boxShadow: '0 0 3px rgba(0,0,0,0.5)',
    transform: 'translate(-50%, -50%)',
    pointerEvents: 'none',
    ...style,
  });

  return (
    <div className={cn('inline-flex', className)}>
      {/* 触发器：色块（棋盘格透出透明度）+ 下拉箭头，参考主流设计工具 */}
      <button
        type="button"
        ref={triggerRef}
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel}，当前 ${value ?? t('colorInput.default')}` : t('colorInput.pickColor')}
        aria-expanded={open}
        title={parsed.unset ? (defaultValue ? `${t('colorInput.default')} (${defaultValue})` : t('colorInput.unsetHint')) : value}
        onClick={openPanel}
        className={cn(
          'flex h-8 w-full items-center gap-1 rounded border border-line bg-canvas px-1 transition-colors',
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-brand/50',
        )}
      >
        <span className="h-6 flex-1 overflow-hidden rounded-sm border border-line" style={previewStyle} />
        <Icon name="chevron-down" size={12} className={cn('shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>

      {open
        ? createPortal(
            <div
              ref={panelRef}
              role="dialog"
              aria-label={ariaLabel ? `${ariaLabel}${t('colorInput.panel')}` : t('colorInput.panel')}
              className="fixed z-popover rounded-lg border border-line bg-surface p-2 shadow-xl"
              style={{ left: pos.left, top: pos.top, width: PANEL_W }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {/* 饱和度/明度区 + 垂直色相条 */}
              <div className="flex gap-2">
                <div
                  ref={svRef}
                  {...svAreaHandlers}
                  className="relative h-36 flex-1 cursor-crosshair touch-none rounded"
                  style={svBg}
                >
                  <span style={handleDot({ left: `${working.s * 100}%`, top: `${(1 - working.v) * 100}%` })} />
                </div>
                <div
                  ref={hueRef}
                  {...hueHandlers}
                  title={t('colorInput.hue')}
                  className="relative w-3 cursor-pointer touch-none rounded-full"
                  style={{
                    backgroundImage: 'linear-gradient(to bottom, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)',
                  }}
                >
                  <span
                    style={handleDot({
                      left: '50%',
                      top: `${(working.h / 360) * 100}%`,
                      width: 16,
                      height: 6,
                      borderRadius: 3,
                      background: `rgb(${hueRgb.r}, ${hueRgb.g}, ${hueRgb.b})`,
                    })}
                  />
                </div>
              </div>

              {/* 透明度条：棋盘格打底 + 向当前色渐变 */}
              {showAlpha ? (
                <div
                  ref={alphaRef}
                  {...alphaHandlers}
                  title={t('colorInput.alpha', { value: Math.round((working.a / 255) * 100) })}
                  className="relative mt-2 h-3 cursor-pointer touch-none rounded-full"
                  style={alphaBarStyle}
                >
                  <span
                    style={handleDot({
                      left: `${(working.a / 255) * 100}%`,
                      top: '50%',
                      width: 6,
                      height: 14,
                      borderRadius: 3,
                      background: `rgba(${workingRgb.r}, ${workingRgb.g}, ${workingRgb.b}, ${(working.a / 255).toFixed(3)})`,
                    })}
                  />
                </div>
              ) : null}

              {/* 数值输入 + 清空/确定 */}
              <div className="mt-2 flex items-center gap-1.5">
                <input
                  ref={inputRef}
                  type="text"
                  value={draft}
                  aria-label={ariaLabel ? `${ariaLabel}${t('colorInput.hex')}` : t('colorInput.hex')}
                  spellCheck={false}
                  onChange={(e) => setDraft(e.target.value)}
                  onFocus={() => setDraft(toRgbaText(workingRgb.r, workingRgb.g, workingRgb.b, working.a))}
                  onBlur={() => {
                    if (draft.trim() !== toRgbaText(workingRgb.r, workingRgb.g, workingRgb.b, working.a)) commitDraft();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      commitDraft();
                      closePanel();
                    }
                  }}
                  className="h-7 min-w-0 flex-1 rounded border border-line bg-canvas px-2 font-mono text-[11px] text-ink focus:border-brand/60 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={clear}
                  className="h-7 shrink-0 rounded border border-line px-2 text-xs text-ink-2 transition-colors hover:bg-canvas hover:text-ink"
                >
                  {t('common.clear')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    commitDraft();
                    closePanel();
                  }}
                  className="h-7 shrink-0 rounded bg-brand px-2 text-xs font-medium text-on-solid transition-opacity hover:opacity-90"
                >
                  {t('common.ok')}
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
