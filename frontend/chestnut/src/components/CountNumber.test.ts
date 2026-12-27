/** CountNumber 纯函数单测：目标值解析（数字型字符串转 number，其余原样） */
import { describe, expect, it } from 'vitest';
import { resolveCountValue } from './CountNumber';

describe('resolveCountValue', () => {
  it('有限数字原样返回', () => {
    expect(resolveCountValue(1024)).toBe(1024);
    expect(resolveCountValue(-3.5)).toBe(-3.5);
    expect(resolveCountValue(0)).toBe(0);
  });

  it('数字型字符串转 number（保留千分位格式化能力）', () => {
    expect(resolveCountValue('12840')).toBe(12840);
    expect(resolveCountValue(' 3.14 ')).toBeCloseTo(3.14, 10);
    expect(resolveCountValue('-42')).toBe(-42);
  });

  it('非数字/空串/Infinity/NaN 原样展示（不做动画）', () => {
    expect(resolveCountValue('华东')).toBe('华东');
    expect(resolveCountValue('')).toBe('');
    expect(resolveCountValue(Infinity)).toBe('Infinity');
    expect(resolveCountValue(NaN)).toBe('NaN');
  });
});
