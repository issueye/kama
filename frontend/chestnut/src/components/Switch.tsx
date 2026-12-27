import { cn } from '../utils/cn';
import { fieldId } from './Field';
import type { ReactNode } from 'react';

export interface SwitchProps {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** 无障碍与 label 关联用 */
  name?: string;
  /** 右侧文案，通常写「启用 / 禁用」的当前含义 */
  label?: ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}

/** 开关：用于 status 一类的即时生效场景（列表行内切换不需要再点保存） */
export function Switch({ checked, onChange, disabled, name, label, size = 'md', className }: SwitchProps) {
  const box = size === 'sm' ? { w: 30, h: 18, k: 14 } : { w: 40, h: 22, k: 18 };
  return (
    <label
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 select-none',
        disabled && 'cursor-not-allowed opacity-60',
        className,
      )}
    >
      <button
        type="button"
        role="switch"
        id={name ? fieldId(name) : undefined}
        aria-checked={checked}
        aria-label={typeof label === 'string' ? label : undefined}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          onChange?.(!checked);
        }}
        className={cn(
          'relative shrink-0 rounded-full transition-colors duration-200',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/30',
          checked ? 'bg-brand' : 'bg-line-strong',
        )}
        style={{ width: box.w, height: box.h }}
      >
        <span
          className={cn(
            'absolute top-1/2 -translate-y-1/2 rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.22)] transition-all duration-200',
            // 无论明暗模式，开关滑块始终保持纯白高对比立体球，修复深色模式下因引用 brand-fg 变黑的显示 BUG
            'bg-white',
          )}
          style={{ width: box.k, height: box.k, left: checked ? box.w - box.k - 2 : 2 }}
        />
      </button>
      {label ? <span className="text-13 text-ink-2">{label}</span> : null}
    </label>
  );
}
