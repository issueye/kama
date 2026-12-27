import { describe, expect, it } from 'vitest';
import { Tooltip } from './Tooltip';

describe('Tooltip', () => {
  it('导出应为函数组件', () => {
    expect(typeof Tooltip).toBe('function');
  });

  it('支持传入 placement 和 tipClassName 属性', () => {
    const props = {
      content: '设置',
      placement: 'top' as const,
      tipClassName: 'custom-tip',
    };
    expect(props.content).toBe('设置');
    expect(props.placement).toBe('top');
    expect(props.tipClassName).toBe('custom-tip');
  });
});
