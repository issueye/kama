import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';
import { Badge } from './Badge';

export interface TabItem {
  key: string;
  label: ReactNode;
  icon?: string;
  /** 计数徽标（如数据集列表的分类条数） */
  count?: number;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  activeKey: string;
  onChange: (key: string) => void;
  /** line=下划线（页面级），capsule=胶囊（卡片内、配置面板） */
  variant?: 'line' | 'capsule';
  /** 是否撑满等宽（配置面板两个页签用） */
  stretch?: boolean;
  className?: string;
}

/** 页签：受控组件，内容区由调用方按 activeKey 自行渲染（避免把布局权交给 Tabs） */
export function Tabs({ items, activeKey, onChange, variant = 'line', stretch, className }: TabsProps) {
  return (
    <div
      role="tablist"
      className={cn(
        'flex items-center gap-1',
        variant === 'line' && 'border-b border-line',
        className,
      )}
    >
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <button
            key={item.key}
            role="tab"
            type="button"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => onChange(item.key)}
            className={cn(
              'relative inline-flex items-center gap-1.5 whitespace-nowrap text-13 transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/25',
              stretch && 'flex-1 justify-center',
              item.disabled && 'cursor-not-allowed opacity-50',
              variant === 'capsule' && 'rounded px-3 py-1.5',
              variant === 'line' && '-mb-px border-b-2 border-transparent px-3 py-2',
              active
                ? variant === 'capsule'
                  ? 'bg-brand-subtle font-medium text-ink-brand'
                  : 'border-brand font-medium text-ink-brand'
                : variant === 'capsule'
                  ? 'text-ink-2 hover:bg-canvas'
                  : 'text-ink-2 hover:text-ink-brand',
            )}
          >
            {item.icon ? <Icon name={item.icon} size={14} /> : null}
            {item.label}
            {item.count !== undefined ? (
              <Badge count={item.count} tone={active ? 'brand' : 'neutral'} hiddenWhenZero />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
