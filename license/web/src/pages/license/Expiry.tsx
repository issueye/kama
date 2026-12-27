/** 到期时间展示：永久/剩余天数/已过期，列表与工作台共用。 */
import type { ReactNode } from 'react';
import { Tag } from 'chestnut';
import type { Rfc3339 } from '@/types/admin';

export function daysUntil(exp: string): number {
  return Math.floor((new Date(exp).getTime() - Date.now()) / 86_400_000);
}

export interface LicenseExpiryProps {
  expiresAt: Rfc3339 | null;
  /** 紧凑模式：不带具体日期，只显示状态标签 */
  compact?: boolean;
}

export function LicenseExpiry({ expiresAt, compact }: LicenseExpiryProps): ReactNode {
  if (!expiresAt) return <Tag tone="success" size="sm">永久授权</Tag>;
  const days = daysUntil(expiresAt);
  if (days < 0) return <Tag tone="danger" size="sm">已过期 {-days} 天</Tag>;
  if (days <= 30) return <Tag tone="warning" size="sm">剩 {days} 天</Tag>;
  if (compact) return <span className="tabular shrink-0 text-xs text-ink-3">{formatDate(expiresAt)}</span>;
  return (
    <span className="tabular shrink-0 text-xs text-ink-3">
      {formatDate(expiresAt)}（剩 {days} 天）
    </span>
  );
}

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
