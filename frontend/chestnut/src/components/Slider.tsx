import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { cn } from '../utils/cn';
import { NumberInput } from './NumberInput';

export interface SliderProps {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** 刻度字典，如 { 0: '0%', 50: '50%', 100: '100%' } */
  marks?: Record<number, ReactNode>;
  /** 开启右侧紧凑数字输入框联动 */
  showInput?: boolean;
  unit?: string;
  ariaLabel?: string;
  className?: string;
  name?: string;
}

const clamp = (val: number, min: number, max: number): number => Math.max(min, Math.min(max, val));

/**
 * 滑动输入条（Slider）：
 * 面向大屏设计器、属性面板与连续数值调节的核心控件。
 * - 基于 PointerCapture 打造极致丝滑的跟手拖拽；
 * - 支持刻度点 Marks、数值提示 Tooltip 与数字输入框双向联动；
 * - 键盘方向键步进微调。
 */
export function Slider({
  value,
  defaultValue = 0,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  marks,
  showInput = false,
  unit,
  ariaLabel,
  className,
  name,
}: SliderProps) {
  const [localVal, setLocalVal] = useState<number>(() => (value !== undefined ? value : defaultValue));
  const [dragging, setDragging] = useState(false);
  const [hovering, setHovering] = useState(false);

  const trackRef = useRef<HTMLDivElement | null>(null);

  const current = value !== undefined ? value : localVal;
  const clamped = clamp(current, min, max);
  const percent = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  const commit = (nextVal: number): void => {
    if (disabled) return;
    const clampedNext = clamp(nextVal, min, max);
    if (value === undefined) {
      setLocalVal(clampedNext);
    }
    onChange?.(clampedNext);
  };

  const calcValueFromEvent = (clientX: number): number => {
    const track = trackRef.current;
    if (!track) return clamped;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return clamped;

    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const stepped = Math.round((raw - min) / step) * step + min;
    return clamp(stepped, min, max);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (disabled) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
    commit(calcValueFromEvent(e.clientX));
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!dragging || disabled) return;
    commit(calcValueFromEvent(e.clientX));
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!dragging) return;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // 忽略部分平台 capture 释放异常
    }
    setDragging(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      commit(clamped + step);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      commit(clamped - step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      commit(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      commit(max);
    }
  };

  const showTooltip = (dragging || hovering) && !disabled;

  return (
    <div className={cn('flex items-center gap-3', className)}>
      {name ? <input type="hidden" name={name} value={clamped} readOnly /> : null}

      <div
        className={cn(
          'relative flex flex-1 select-none items-center py-2 cursor-pointer',
          disabled && 'cursor-not-allowed opacity-50',
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
      >
        {/* 底层轨道 */}
        <div ref={trackRef} className="relative h-1.5 w-full rounded-full bg-line overflow-hidden">
          {/* 激活进度段 */}
          <div
            className="absolute left-0 top-0 h-full rounded-full bg-brand transition-all duration-75"
            style={{ width: `${percent}%` }}
          />
        </div>

        {/* 刻度点 Marks */}
        {marks
          ? Object.keys(marks).map((mStr) => {
              const mNum = Number(mStr);
              const mPercent = max > min ? ((mNum - min) / (max - min)) * 100 : 0;
              const isPast = mNum <= clamped;
              return (
                <div
                  key={mStr}
                  className="absolute -translate-x-1/2 flex flex-col items-center pointer-events-none"
                  style={{ left: `${mPercent}%` }}
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full ring-2 ring-surface',
                      isPast ? 'bg-brand' : 'bg-line-strong',
                    )}
                  />
                  <span className="mt-2 text-10 text-ink-3 whitespace-nowrap">{marks[mNum]}</span>
                </div>
              );
            })
          : null}

        {/* 滑块 Thumb */}
        <div
          role="slider"
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={clamped}
          aria-disabled={disabled || undefined}
          tabIndex={disabled ? -1 : 0}
          onKeyDown={handleKeyDown}
          style={{ left: `${percent}%` }}
          className={cn(
            'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 size-4 rounded-full',
            'border-2 border-brand bg-white shadow-sm transition-transform',
            'hover:scale-110 focus:scale-110 focus:outline-none focus:ring-2 focus:ring-brand/30',
            dragging && 'scale-110 cursor-grabbing',
          )}
        >
          {/* 数值提示气泡 */}
          {showTooltip ? (
            <div className="absolute -top-7 left-1/2 -translate-x-1/2 rounded bg-tip px-1.5 py-0.5 text-10 font-mono text-tip-fg shadow-popup pointer-events-none animate-menu-in whitespace-nowrap">
              {clamped}
              {unit ? unit : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* 右侧数字输入框联动 */}
      {showInput ? (
        <div className="w-20 shrink-0">
          <NumberInput
            size="sm"
            min={min}
            max={max}
            step={step}
            unit={unit}
            value={clamped}
            disabled={disabled}
            onChange={(v) => v !== null && commit(v)}
          />
        </div>
      ) : null}
    </div>
  );
}
