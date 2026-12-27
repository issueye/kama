import { describe, expect, it } from 'vitest';
import { StatCard } from './StatCard';

/** 在渲染出的元素树里按 className 片段查找，返回命中的完整 className */
function findClassNameByClass(node: unknown, needle: string): string | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const el = node as { props?: { className?: string; children?: unknown } };
  if (el.props?.className?.includes(needle)) return el.props.className;
  const children = el.props?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = findClassNameByClass(child, needle);
      if (found) return found;
    }
    return undefined;
  }
  return children ? findClassNameByClass(children, needle) : undefined;
}

describe('StatCard', () => {
  it('导出应为函数组件', () => {
    expect(typeof StatCard).toBe('function');
  });

  it('卡片外观遵循 DOC-05 §7：圆角 8px、1px 边框、无阴影、无 hover 抬升', () => {
    const result = StatCard({ title: '用户数', value: 12 }) as React.ReactElement<{ className?: string }>;
    const className = result.props.className ?? '';

    expect(className).toContain('rounded-lg');
    expect(className).toContain('border-line');
    // 圆角上限 8px：rounded-xl 为 12px，仅弹层可用
    expect(className).not.toContain('rounded-xl');
    // 卡片默认无阴影，hover 只改背景色（§3.4 #4）
    expect(className).not.toContain('shadow-1');
    expect(className).not.toContain('hover:shadow');
    expect(className).not.toContain('transition-shadow');
  });

  it('数值字重为 600（DOC-05 字重只用 400/500/600）', () => {
    const result = StatCard({ title: '用户数', value: 12 });
    const valueClassName = findClassNameByClass(result, 'text-24');

    expect(valueClassName).toBeDefined();
    expect(valueClassName).toContain('font-semibold');
    expect(valueClassName).not.toContain('font-bold');
  });
});
