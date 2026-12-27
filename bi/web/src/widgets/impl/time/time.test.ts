import { describe, expect, it } from 'vitest';
import { TIME_PARTS, timePartText } from './index';

describe('time 部件拆分', () => {
  const d = new Date(2026, 7, 31, 9, 5, 3); // 2026-08-31 09:05:03 周一

  it('timePartText：年/月/日/时/分/秒/星期 各档文本正确（月日时分秒补零）', () => {
    expect(timePartText(d, 'year')).toBe('2026');
    expect(timePartText(d, 'month')).toBe('08');
    expect(timePartText(d, 'day')).toBe('31');
    expect(timePartText(d, 'hour')).toBe('09');
    expect(timePartText(d, 'minute')).toBe('05');
    expect(timePartText(d, 'second')).toBe('03');
    expect(timePartText(d, 'weekday')).toBe('星期一');
  });

  it('timePartText：clock 档返回空串（由组件按 showDate/showSeconds 渲染）', () => {
    expect(timePartText(d, 'clock')).toBe('');
  });

  it('TIME_PARTS：8 档且 key 唯一', () => {
    expect(TIME_PARTS).toHaveLength(8);
    expect(new Set(TIME_PARTS.map((p) => p.key)).size).toBe(8);
  });
});
