import { describe, expect, it } from 'vitest';
import { formatBytes, formatCompact, formatDate, formatDuration, formatNumber, formatRelativeTime } from './format';

describe('formatDate', () => {
  it('空值与非法值回占位', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('')).toBe('—');
    expect(formatDate('not-a-date')).toBe('—');
    expect(formatDate(undefined, 'date', '—')).toBe('—');
  });
  it('三种粒度', () => {
    const d = new Date(2026, 11, 28, 9, 5, 7);
    expect(formatDate(d, 'date')).toBe('2026-12-28');
    expect(formatDate(d, 'datetime')).toBe('2026-12-28 09:05');
    expect(formatDate(d, 'second')).toBe('2026-12-28 09:05:07');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date(2026, 11, 28, 12, 0, 0).getTime();
  it('分档', () => {
    expect(formatRelativeTime(now - 30_000, now)).toBe('刚刚');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 分钟前');
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3 小时前');
    expect(formatRelativeTime(now - 2 * 86_400_000, now)).toBe('2 天前');
    expect(formatRelativeTime(null, now)).toBe('—');
  });
});

describe('formatNumber/Compact/Bytes/Duration', () => {
  it('千分位与小数', () => {
    expect(formatNumber(1234567.891)).toBe('1,234,567.891');
    expect(formatNumber(1234.5, { decimals: 2 })).toBe('1,234.50');
    expect(formatNumber('abc')).toBe('—');
    expect(formatNumber(null)).toBe('—');
  });
  it('万/亿与字节', () => {
    expect(formatCompact(12345)).toBe('1.23万');
    expect(formatCompact(123456789)).toBe('1.23亿');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(-1)).toBe('—');
    expect(formatDuration(250)).toBe('250 ms');
    expect(formatDuration(1500)).toBe('1.5 s');
  });
});
