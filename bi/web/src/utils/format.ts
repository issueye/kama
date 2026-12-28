/**
 * 展示格式化。入参一律接受后端契约里的 string 形态（RFC3339 / JSON number 字符串）。
 * 后端所有时间都是 UTC 带 Z（DOC-04 §1 时间），本地化展示统一走这里，禁止各页面手写。
 */
import type { CellValue } from '@/types/dataset';

/** 时间展示格式：date=仅日期；datetime=日期+时分；second=日期+时分秒 */
export type DateFormat = 'date' | 'datetime' | 'second';

const pad = (n: number): string => String(n).padStart(2, '0');

/** 无法解析（空串、null、非法字符串）时返回 placeholder，保证表格不出现 Invalid Date */
export function formatDate(value: string | number | Date | null | undefined, format: DateFormat = 'datetime', placeholder = '—'): string {
  if (value === null || value === undefined || value === '') return placeholder;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return placeholder;
  const ymd = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (format === 'date') return ymd;
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return format === 'second' ? `${ymd} ${hm}:${pad(date.getSeconds())}` : `${ymd} ${hm}`;
}

/**
 * 相对时间（列表页常用）：1 分钟内「刚刚」，1 小时内「N 分钟前」，24 小时内「N 小时前」，
 * 7 天内「N 天前」，更久回落到日期。
 */
export function formatRelativeTime(value: string | number | Date | null | undefined, now: number = Date.now()): string {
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
  /** 小数位，默认最多 2 位；传 0 表示取整 */
  decimals?: number;
  /** 是否加千分位，默认 true */
  thousand?: boolean;
}

/** 数字格式化；NaN / null / 空串统一返回 '—'，避免大屏出现 NaN 字面量 */
export function formatNumber(value: CellValue | number | null | undefined, options: NumberFormatOptions = {}): string {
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

/**
 * 大数缩写（指标卡专用）：1234567 → 123.46万、1.2亿。
 * 超过 1e8 用「亿」，否则用「万」，小于 1 万原样输出。
 */
export function formatCompact(value: CellValue | number | null | undefined, fractionDigits = 2): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  if (abs >= 1e8) return `${(num / 1e8).toFixed(fractionDigits)}亿`;
  if (abs >= 1e4) return `${(num / 1e4).toFixed(fractionDigits)}万`;
  return formatNumber(num, { thousand: true });
}

/** 文件大小：B / KB / MB / GB，保留一位小数（附件与导出提示用） */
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

/** 毫秒耗时：<1000 显示 ms，否则保留一位小数的秒（连接测试、查询耗时用） */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

/**
 * 单元格值 → 展示文本（QueryResult.rows 的值域见 DOC-04 §4.2）。
 * null 显示占位符；超安全整数的字符串原样输出，避免 Number 转换丢精度；
 * 脚本数据集的数组 / 对象复合值以紧凑 JSON 展示（如 ["1月","2月"]）。
 */
export function formatCellValue(value: CellValue | undefined, placeholder = '—'): string {
  if (value === null || value === undefined) return placeholder;
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'number') return formatNumber(value, { thousand: true });
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return placeholder;
    }
  }
  return String(value);
}
