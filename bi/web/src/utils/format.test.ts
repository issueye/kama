/** formatCellValue 单测：M25 脚本数据集复合值（数组 / 对象）以 JSON 展示 */
import { describe, expect, it } from 'vitest';
import { formatCellValue } from './format';

describe('formatCellValue', () => {
  it('基础标量：null 占位、布尔中文、数字千分位', () => {
    expect(formatCellValue(null)).toBe('—');
    expect(formatCellValue(undefined)).toBe('—');
    expect(formatCellValue(true)).toBe('是');
    expect(formatCellValue(false)).toBe('否');
    expect(formatCellValue(12345.6)).toBe('12,345.6');
    expect(formatCellValue('plain')).toBe('plain');
  });

  it('数组复合值以紧凑 JSON 展示', () => {
    expect(formatCellValue(['1月', '2月'])).toBe('["1月","2月"]');
    expect(formatCellValue([1, 2, 3])).toBe('[1,2,3]');
  });

  it('对象复合值以紧凑 JSON 展示（替代 [object Object]）', () => {
    expect(formatCellValue({ keep: 'nested' })).toBe('{"keep":"nested"}');
    expect(formatCellValue({ start: { count: 42 } })).toBe('{"start":{"count":42}}');
  });

  it('空对象 / 空数组同样 JSON 化', () => {
    expect(formatCellValue({})).toBe('{}');
    expect(formatCellValue([])).toBe('[]');
  });

  it('自定义占位符对 null 生效', () => {
    expect(formatCellValue(null, 'N/A')).toBe('N/A');
  });
});
