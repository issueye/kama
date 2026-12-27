import { describe, expect, it } from 'vitest';
import { MultiSelect } from './MultiSelect';

describe('MultiSelect', () => {
  it('导出应为函数组件', () => {
    expect(typeof MultiSelect).toBe('function');
  });
});
