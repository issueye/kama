/**
 * 展示格式化工具函数
 */

export type CellValue = string | number | null | undefined;
export type DateFormat = 'date' | 'datetime' | 'second';

const pad = (n: number): string => String(n).padStart(2, '0');

export function formatDate(
  value: string | number | Date | null | undefined,
  format: DateFormat = 'datetime',
  placeholder = '—',
): string {
  if (value === null || value === undefined || value === '') return placeholder;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return placeholder;
  const ymd = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (format === 'date') return ymd;
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return format === 'second' ? `${ymd} ${hm}:${pad(date.getSeconds())}` : `${ymd} ${hm}`;
}

export function formatRelativeTime(
  value: string | number | Date | null | undefined,
  now: number = Date.now(),
): string {
  if (value === null || value === undefined || value === '') return '—';
  const date = value instanceof Date ? value : new Date(value);
  const ts = date.getTime();
  if (Number.isNaN(ts)) return '—';
  const diff = now - ts;
  if (diff < 0) return formatDate(date, 'datetime');
  const min = Math.floor(diff / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.floor(hour / 24);
  if (day <= 7) return `${day} 天前`;
  return formatDate(date, 'date');
}

export interface NumberFormatOptions {
  decimals?: number;
  thousand?: boolean;
}

export function formatNumber(
  value: CellValue | number | null | undefined,
  options: NumberFormatOptions = {},
): string {
  const { decimals, thousand = true } = options;
  if (value === null || value === undefined || value === '') return '—';
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '—';
  const fixed = decimals === undefined ? undefined : num.toFixed(decimals);
  const text = fixed ?? String(num);
  if (!thousand) return text;
  const [intPart, fracPart] = text.split('.');
  const grouped = (intPart ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fracPart === undefined ? grouped : `${grouped}.${fracPart}`;
}

export function formatCompact(value: CellValue | number | null | undefined, fractionDigits = 2): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  if (abs >= 1e8) return `${(num / 1e8).toFixed(fractionDigits)}亿`;
  if (abs >= 1e4) return `${(num / 1e4).toFixed(fractionDigits)}万`;
  return formatNumber(num, { thousand: true });
}

export function formatBytes(bytes: number, placeholder = '—'): string {
  if (!Number.isFinite(bytes) || bytes < 0) return placeholder;
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit] ?? 'TB'}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}
