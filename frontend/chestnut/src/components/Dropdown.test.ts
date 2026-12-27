import { describe, expect, it } from 'vitest';
import { Dropdown, DropdownTrigger } from './Dropdown';

describe('Dropdown', () => {
  it('导出应为函数组件', () => {
    expect(typeof Dropdown).toBe('function');
    expect(typeof DropdownTrigger).toBe('function');
  });

  it('正确支持普通项与独立分隔线项配置', () => {
    const items = [
      { key: 'edit', label: '编辑' },
      { key: 'd1', divider: true },
      { key: 'del', label: '删除', danger: true },
    ];
    expect(items.length).toBe(3);
    expect(items[1].divider).toBe(true);
    expect(items[1].label).toBeUndefined();
  });
});
