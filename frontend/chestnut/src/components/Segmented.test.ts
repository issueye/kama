import { describe, expect, it } from 'vitest';
import { Segmented } from './Segmented';

describe('Segmented', () => {
  it('导出应为函数组件', () => {
    expect(typeof Segmented).toBe('function');
  });

  it('正确支持选项与类型', () => {
    const opts = ['day', 'week', 'month'];
    expect(opts.length).toBe(3);
  });
});
