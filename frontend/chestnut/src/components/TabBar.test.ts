import { describe, expect, it } from 'vitest';
import { TabBar, nextActiveTabKey, type TabBarItem } from './TabBar';

const items = (keys: string[]): TabBarItem[] => keys.map((key) => ({ key, label: key }));

describe('TabBar', () => {
  it('导出应为函数组件', () => {
    expect(typeof TabBar).toBe('function');
  });

  describe('nextActiveTabKey', () => {
    it('关掉非激活项时保持原激活项不变', () => {
      expect(nextActiveTabKey(items(['a', 'b', 'c']), 'c', 'a')).toBe('a');
    });

    it('关掉激活项时激活右邻', () => {
      expect(nextActiveTabKey(items(['a', 'b', 'c']), 'b', 'b')).toBe('c');
      expect(nextActiveTabKey(items(['a', 'b', 'c']), 'a', 'a')).toBe('b');
    });

    it('关掉末项（无右邻）时回退左邻', () => {
      expect(nextActiveTabKey(items(['a', 'b']), 'b', 'b')).toBe('a');
    });

    it('关到列表为空时返回空串', () => {
      expect(nextActiveTabKey(items(['a']), 'a', 'a')).toBe('');
      expect(nextActiveTabKey([], 'a', 'a')).toBe('');
    });

    it('传了不存在的 key 时不误改激活项', () => {
      expect(nextActiveTabKey(items(['a', 'b']), 'ghost', 'a')).toBe('a');
    });

    it('只读入参，不修改调用方的数组', () => {
      const source = items(['a', 'b']);
      nextActiveTabKey(source, 'a', 'a');
      expect(source.map((item) => item.key)).toEqual(['a', 'b']);
    });
  });
});
