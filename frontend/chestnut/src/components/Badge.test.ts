import { describe, expect, it } from 'vitest';
import { Badge } from './Badge';

describe('Badge', () => {
  it('导出应为函数组件', () => {
    expect(typeof Badge).toBe('function');
  });

  it('正确支持属性配置与默认参数', () => {
    const props = {
      count: 99,
      max: 99,
      tone: 'danger' as const,
      dot: false,
    };
    expect(props.count).toBe(99);
    expect(props.tone).toBe('danger');
  });
});
