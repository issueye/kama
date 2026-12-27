import { describe, expect, it } from 'vitest';
import { resolveSelectValue } from './Select';
import type { SelectOption } from './Select';

/** resolveSelectValue：把 DOM select 回传的字符串映射回 options 的原始类型值 */
describe('resolveSelectValue', () => {
  const options: SelectOption<string | number>[] = [
    { value: 'mysql', label: 'MySQL' },
    { value: 1, label: '一级' },
    { value: 2, label: '二级' },
    { value: 10, label: '十级' },
  ];

  it('字符串选项原样回传', () => {
    expect(resolveSelectValue(options, 'mysql')).toBe('mysql');
  });

  it('数字选项回传 number 而非字符串', () => {
    const value = resolveSelectValue(options, '1');
    expect(value).toBe(1);
    expect(typeof value).toBe('number');
    expect(resolveSelectValue(options, '10')).toBe(10);
  });

  it('空串表示未选，恒回传空串', () => {
    expect(resolveSelectValue(options, '')).toBe('');
  });

  it('未命中的值（如被禁用项被浏览器清空）回退为空串', () => {
    expect(resolveSelectValue(options, '99')).toBe('');
  });
});
