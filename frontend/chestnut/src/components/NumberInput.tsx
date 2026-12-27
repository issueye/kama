import { forwardRef, useEffect, useState } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Input, type InputProps } from './Input';
import { useLocaleText } from '../locale';
import type { ControlSize } from './internal';

export interface NumberInputProps
  extends Omit<InputProps, 'value' | 'onChange' | 'type' | 'step' | 'min' | 'max' | 'className'> {
  value?: number | null;
  onChange?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  /** 单位后缀，仅展示（如 px、秒） */
  unit?: string;
  /** 是否允许清空：true 时清空回传 null，否则回传 min 或 0 */
  nullable?: boolean;
  size?: ControlSize;
  /** 作用于外层容器（本组件是「盒状控件」，宽度由容器决定） */
  className?: string;
}

const clamp = (n: number, min?: number, max?: number): number => {
  let v = n;
  if (typeof min === 'number') v = Math.max(min, v);
  if (typeof max === 'number') v = Math.min(max, v);
  return v;
};

/**
 * 工业级受控数字输入控件（Delphi/Figma 属性面板级体验）。
 * - 输入自由：打字过程中支持临时空串、负号、删除，绝不在用户打字每一步强行截断或阻止输入；
 * - 失焦智能兜底：onBlur 或按 Enter 时统一执行 clamp(min, max) 校验与格式化；
 * - 滚轮防误触：滚轮不改值；
 * - 步进微调：↑↓ 步进，Shift 加速 10 倍。
 */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(
  {
    value,
    onChange,
    min,
    max,
    step = 1,
    unit,
    nullable = true,
    size = 'md',
    className,
    disabled,
    onFocus,
    onBlur,
    onKeyDown,
    ...rest
  },
  ref,
) {
  const t = useLocaleText();
  const fallback = clamp(0, min, max);
  const [focused, setFocused] = useState(false);
  const [localText, setLocalText] = useState<string>(() => (value !== undefined && value !== null ? String(value) : ''));

  // 当外部 value 发生变化且当前用户未在输入时，同步 localText
  useEffect(() => {
    if (!focused) {
      setLocalText(value !== undefined && value !== null ? String(value) : '');
    }
  }, [value, focused]);

  // 打字输入处理：允许自由输入任意字符
  const handleInputChange = (raw: string): void => {
    setLocalText(raw);
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '+') {
      if (nullable) {
        onChange?.(null);
      }
      return;
    }
    const num = Number(trimmed);
    if (Number.isFinite(num)) {
      // 打字过程不强行 clamp（以免阻断 1 -> 100 的中间态），失焦/回车时由 commitFinal 统一收口
      onChange?.(num);
    }
  };

  // 失焦或回车提交：执行边界约束与格式化
  const commitFinal = (): void => {
    const trimmed = localText.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '+') {
      if (nullable) {
        onChange?.(null);
        setLocalText('');
      } else {
        onChange?.(fallback);
        setLocalText(String(fallback));
      }
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      const resetVal = value !== undefined && value !== null ? value : nullable ? null : fallback;
      onChange?.(resetVal);
      setLocalText(resetVal !== null && resetVal !== undefined ? String(resetVal) : '');
      return;
    }

    const clamped = clamp(num, min, max);
    onChange?.(clamped);
    setLocalText(String(clamped));
  };

  const nudge = (delta: number): void => {
    if (disabled) return;
    const current = value !== undefined && value !== null ? value : fallback;
    const next = clamp(current + delta, min, max);
    setLocalText(String(next));
    onChange?.(next);
  };

  return (
    <div className={cn('relative flex items-center', className)}>
      <Input
        ref={ref}
        size={size}
        type="text"
        inputMode="decimal"
        disabled={disabled}
        className={cn('tabular', unit ? 'pr-14' : 'pr-7')}
        value={localText}
        onChange={(e) => handleInputChange(e.target.value)}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          commitFinal();
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            nudge(e.shiftKey ? step * 10 : step);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            nudge(e.shiftKey ? -step * 10 : -step);
          } else if (e.key === 'Enter') {
            commitFinal();
            e.currentTarget.blur();
          }
          onKeyDown?.(e);
        }}
        {...rest}
      />
      <div className="absolute right-1 flex h-full items-center gap-0.5">
        {unit ? <span className="pointer-events-none text-xs text-ink-3">{unit}</span> : null}
        <span className="flex flex-col">
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('numberInput.increase')}
            disabled={disabled}
            onClick={() => nudge(step)}
            className="rounded p-px text-ink-3 transition-colors hover:bg-canvas hover:text-ink-brand disabled:opacity-40"
          >
            <Icon name="chevron-up" size={11} strokeWidth={2.4} />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('numberInput.decrease')}
            disabled={disabled}
            onClick={() => nudge(-step)}
            className="rounded p-px text-ink-3 transition-colors hover:bg-canvas hover:text-ink-brand disabled:opacity-40"
          >
            <Icon name="chevron-down" size={11} strokeWidth={2.4} />
          </button>
        </span>
      </div>
    </div>
  );
});
