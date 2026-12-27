import { describe, expect, it } from 'vitest';
import { Popconfirm } from './Popconfirm';

describe('Popconfirm', () => {
  it('导出应为函数组件', () => {
    expect(typeof Popconfirm).toBe('function');
  });
});
