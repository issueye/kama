import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SearchBar, SearchField } from './SearchBar';

describe('SearchBar 搜索栏组件', () => {
  it('正确导出 SearchBar 与 SearchField 组件', () => {
    expect(typeof SearchBar).toBe('function');
    expect(typeof SearchField).toBe('function');
  });

  it('默认去除外部框，无 border 与卡片背景样式', () => {
    const html = renderToString(
      React.createElement(
        SearchBar,
        { onSearch: () => {} },
        React.createElement('span', null, '筛选字段'),
      ),
    );

    expect(html).toContain('<form');
    expect(html).not.toContain('border-line');
    expect(html).not.toContain('bg-surface');
    expect(html).toContain('items-center');
  });

  it('bordered 为 true 时保留独立卡片边框与内边距', () => {
    const html = renderToString(
      React.createElement(
        SearchBar,
        { bordered: true, onSearch: () => {} },
        React.createElement('span', null, '筛选字段'),
      ),
    );

    expect(html).toContain('<form');
    expect(html).toContain('border-line');
    expect(html).toContain('bg-surface');
    expect(html).toContain('rounded-lg');
  });
});
