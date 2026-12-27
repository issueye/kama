import { describe, expect, it } from 'vitest';
import { Slider } from './Slider';

describe('Slider', () => {
  it('导出应为函数组件', () => {
    expect(typeof Slider).toBe('function');
  });
});
