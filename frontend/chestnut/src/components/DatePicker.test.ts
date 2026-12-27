import { describe, expect, it } from 'vitest';
import { DatePicker, formatDate, formatDateTime, parseDate, parseDateTime } from './DatePicker';

describe('DatePicker', () => {
  it('formatDate 与 parseDate 应正确互转', () => {
    const d = new Date(2026, 8, 6); // 9月6日
    const str = formatDate(d);
    expect(str).toBe('2026-09-06');

    const parsed = parseDate('2026-09-06');
    expect(parsed).not.toBeNull();
    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(8);
    expect(parsed?.getDate()).toBe(6);
  });

  it('非法日期字符串 parse 应返回 null', () => {
    expect(parseDate('invalid')).toBeNull();
    expect(parseDate('')).toBeNull();
  });

  it('formatDateTime 与 parseDateTime 应正确互转（含时分）', () => {
    const d = new Date(2026, 8, 6, 9, 5); // 2026-09-06 09:05
    expect(formatDateTime(d)).toBe('2026-09-06 09:05');

    const parsed = parseDateTime('2026-09-06 09:05');
    expect(parsed?.getHours()).toBe(9);
    expect(parsed?.getMinutes()).toBe(5);
    expect(formatDateTime(parsed as Date)).toBe('2026-09-06 09:05');
  });

  it('parseDateTime 应宽松接受 date-only 与 T 分隔（便于与 RFC3339 互通）', () => {
    // 只有日期的值按 00:00 处理
    const dateOnly = parseDateTime('2026-09-06');
    expect(dateOnly?.getHours()).toBe(0);
    expect(dateOnly?.getMinutes()).toBe(0);

    // datetime-local 形态（T 分隔）应被接受
    const withT = parseDateTime('2026-09-06T18:30');
    expect(withT?.getHours()).toBe(18);
    expect(withT?.getMinutes()).toBe(30);

    // 非法输入
    expect(parseDateTime('2026/09/06')).toBeNull();
    expect(parseDateTime('')).toBeNull();
    expect(parseDateTime(null)).toBeNull();
  });

  it('导出应为函数组件', () => {
    expect(typeof DatePicker).toBe('function');
  });
});
