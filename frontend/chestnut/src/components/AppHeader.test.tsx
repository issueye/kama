import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppHeader } from './AppHeader';

describe('AppHeader', () => {
  it('renders the full header and segmented brand slot', () => {
    const html = renderToStaticMarkup(
      createElement(AppHeader, {
        brand: { title: 'Aluka Ops' },
        children: createElement('span', null, '页面标题'),
      }),
    );
    expect(html).toContain('data-app-header');
    expect(html).toContain('data-app-header-brand');
    expect(html).toContain('Aluka Ops');
    expect(html).toContain('页面标题');
    expect(html).toContain('h-header');
  });

  it('uses the collapsed brand width', () => {
    const html = renderToStaticMarkup(
      createElement(AppHeader, { collapsed: true, brand: { title: 'Aluka Ops' }, children: null }),
    );
    expect(html).toContain('w-14');
    expect(html).not.toContain('Aluka Ops');
  });
});
