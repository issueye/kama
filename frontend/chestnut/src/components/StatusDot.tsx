import { cn } from '../utils/cn';

export interface StatusDotProps {
  /** 语义状态：success=正常绿，neutral=中性灰（草稿/未启用），warning=橙（已下线） */
  tone?: 'success' | 'neutral' | 'warning';
  text: string;
  className?: string;
}

const TONE = {
  success: { dot: 'bg-success', text: 'text-success' },
  neutral: { dot: 'bg-ink-dis', text: 'text-ink-3' },
  warning: { dot: 'bg-warning', text: 'text-warning' },
} as const;

/** 状态点 + 文字（DOC-05 §9.8：状态用 6px 圆点 + 文字，色取语义档） */
export function StatusDot({ tone = 'success', text, className }: StatusDotProps) {
  const t = TONE[tone];
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <span aria-hidden className={cn('size-1.5 rounded-full', t.dot)} />
      <span className={t.text}>{text}</span>
    </span>
  );
}
