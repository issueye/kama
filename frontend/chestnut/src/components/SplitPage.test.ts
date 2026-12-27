import React from 'react';
import { describe, expect, it } from 'vitest';
import { SplitBody, SplitPage, SplitPane, SplitToolbar, type SplitPaneWidth } from './SplitPage';

/**
 * 分栏（主从）布局元语回归（DOC-05 §6.4）。
 * 这些断言锁定「字典管理页」提炼出的四条硬规则，防止后续页面又写回卡片 + gap、
 * 自定宽度、顶栏不等高、整页滚动。
 */
const classNameOf = (element: React.ReactElement<{ className?: string }>): string =>
  element.props.className ?? '';

describe('SplitPage 分栏布局元语', () => {
  it('容器用 divide 分隔线切分栏位，且 lg 起才左右分栏（窄屏堆叠）', () => {
    const page = SplitPage({ children: '栏位' }) as React.ReactElement<{ className?: string }>;
    const cls = classNameOf(page);

    expect(cls).toContain('divide-y');
    expect(cls).toContain('divide-line');
    expect(cls).toContain('lg:flex-row');
    expect(cls).toContain('lg:divide-x');
    expect(cls).toContain('lg:divide-y-0');
    // 分栏必须由分隔线切分，不允许再叠卡片/间距
    expect(cls).not.toContain('gap-');
    expect(cls).not.toContain('rounded');
    expect(cls).not.toContain('border-line');
  });

  it('容器自带视口高度约束（h-full min-h-0），保证栏位内滚动可分配高度', () => {
    const page = SplitPage({ children: '栏位' }) as React.ReactElement<{ className?: string }>;
    const cls = classNameOf(page);

    expect(cls).toContain('h-full');
    expect(cls).toContain('min-h-0');
  });

  it('栏位宽度只允许固定档位，不接受裸像素', () => {
    const cases: Array<[SplitPaneWidth, string[]]> = [
      ['wide', ['w-full', 'shrink-0', 'lg:w-[450px]', 'xl:w-[480px]']],
      ['medium', ['w-full', 'shrink-0', 'lg:w-[360px]', 'xl:w-[380px]']],
      ['narrow', ['w-full', 'shrink-0', 'lg:w-[260px]', 'xl:w-[280px]']],
      ['compact', ['w-full', 'shrink-0', 'lg:w-[220px]', 'xl:w-[240px]']],
      ['main', ['min-w-0', 'flex-1']],
    ];

    for (const [width, expected] of cases) {
      const pane = SplitPane({ width, children: '内容' }) as React.ReactElement<{ className?: string }>;
      const cls = classNameOf(pane);
      for (const token of expected) {
        expect(cls, `width=${width} 应包含 ${token}`).toContain(token);
      }
    }
  });

  it('栏位默认为主区（main），并自带 p-4 sm:p-5 内边距与 min-h-0', () => {
    const pane = SplitPane({ children: '内容' }) as React.ReactElement<{ className?: string }>;
    const cls = classNameOf(pane);

    expect(cls).toContain('flex-1');
    expect(cls).toContain('min-h-0');
    expect(cls).toContain('flex-col');
    expect(cls).toContain('p-4');
    expect(cls).toContain('sm:p-5');
  });

  it('顶栏强制 h-8 等高对齐（左右两栏顶栏不许各写各的高度）', () => {
    const toolbar = SplitToolbar({ children: '查询' }) as React.ReactElement<{ className?: string }>;
    const cls = classNameOf(toolbar);

    expect(cls).toContain('h-8');
    expect(cls).toContain('mb-4');
    expect(cls).toContain('shrink-0');
    expect(cls).toContain('items-center');
    expect(cls).toContain('justify-between');
    // 顶栏是等高容器，不应再带纵向内边距（会破坏 h-8）
    expect(cls).not.toContain('py-');
  });

  it('内容区为列内滚动（min-h-0 flex-1 overflow-auto），不依赖整页滚动', () => {
    const body = SplitBody({ children: '表格' }) as React.ReactElement<{ className?: string }>;
    const cls = classNameOf(body);

    expect(cls).toContain('min-h-0');
    expect(cls).toContain('flex-1');
    expect(cls).toContain('overflow-auto');
  });

  it('支持透传 className 以承载页面级微调', () => {
    const page = SplitPage({ children: '栏位', className: 'custom-page' }) as React.ReactElement<{ className?: string }>;
    const pane = SplitPane({ children: '内容', className: 'custom-pane' }) as React.ReactElement<{ className?: string }>;
    const body = SplitBody({ children: '表格', className: 'custom-body' }) as React.ReactElement<{ className?: string }>;

    expect(classNameOf(page)).toContain('custom-page');
    expect(classNameOf(pane)).toContain('custom-pane');
    expect(classNameOf(body)).toContain('custom-body');
  });
});
