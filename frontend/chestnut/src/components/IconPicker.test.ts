import { describe, expect, it } from 'vitest';
import { IconPicker, filterIcons } from './IconPicker';
import { ICON_NAMES } from './Icon';

describe('IconPicker', () => {
  it('导出应为函数组件', () => {
    expect(typeof IconPicker).toBe('function');
  });

  describe('filterIcons', () => {
    it('空关键字返回全量', () => {
      expect(filterIcons(['a', 'b'], '')).toEqual(['a', 'b']);
      expect(filterIcons(['a', 'b'], '   ')).toEqual(['a', 'b']);
    });

    it('大小写不敏感', () => {
      expect(filterIcons(['menu-fold'], 'MENU')).toEqual(['menu-fold']);
      expect(filterIcons(['menu-fold'], 'Fold')).toEqual(['menu-fold']);
    });

    it('子串匹配（使用者记不住完整拼写）', () => {
      expect(filterIcons(['menu-fold', 'menu-unfold', 'dashboard'], 'fold')).toEqual([
        'menu-fold',
        'menu-unfold',
      ]);
    });

    it('关键字两侧空白先裁掉', () => {
      expect(filterIcons(['grid'], '  grid  ')).toEqual(['grid']);
    });

    it('无命中返回空数组', () => {
      expect(filterIcons(['grid'], 'nope')).toEqual([]);
    });

    it('返回新数组，不泄漏内部引用（避免调用方误改图标全集）', () => {
      const source = ['a', 'b'];
      const result = filterIcons(source, '');
      expect(result).not.toBe(source);
      result.push('c');
      expect(source).toEqual(['a', 'b']);
    });

    it('真实图标全集可被关键字切分', () => {
      expect(ICON_NAMES.length).toBeGreaterThan(40);
      const folds = filterIcons(ICON_NAMES, 'fold');
      expect(folds).toContain('menu-fold');
      expect(folds).toContain('menu-unfold');
      expect(filterIcons(ICON_NAMES, 'zzz-not-an-icon')).toEqual([]);
    });
  });
});
