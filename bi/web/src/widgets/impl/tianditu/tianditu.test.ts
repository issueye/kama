/** tianditu 工具单测（M54：innerHTML 注入防护） */
import { describe, expect, it } from 'vitest';
import { escapeHtml } from './html';
import { normalizeTiandituOption } from './normalize';

describe('escapeHtml', () => {
  it('转义全部 HTML 特殊字符', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)">')).toBe(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;',
    );
    expect(escapeHtml("a&b'c")).toBe('a&amp;b&#39;c');
  });

  it('空值安全输出空串', () => {
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });
});

describe('normalizeTiandituOption（M58 分组契约）', () => {
  it('历史扁平形态 → 分组输出且值保留', () => {
    const n = normalizeTiandituOption({
      layerType: 'img',
      filterTheme: 'aurora',
      showAnnotation: false,
      locationPreset: 'beijing',
      centerLng: 116.4,
      centerLat: 39.9,
      zoom: 10,
      draggable: false,
      zoomable: false,
      scatter: { show: false, pointColor: '#fff' },
    });
    expect(n.base).toEqual({ layerType: 'img', filterTheme: 'aurora', showAnnotation: false });
    expect(n.center).toMatchObject({ locationPreset: 'beijing', centerLng: 116.4, centerLat: 39.9, zoom: 10 });
    expect(n.interaction).toEqual({ draggable: false, zoomable: false });
    expect(n.scatter.show).toBe(false);
    expect(n.scatter.pointColor).toBe('#fff');
    expect(n.flight.show).toBe(true);
  });

  it('分组形态幂等透传并钳制非法值', () => {
    const n = normalizeTiandituOption({
      base: { layerType: 'bad', filterTheme: 'bad', showAnnotation: true },
      center: { centerLng: 999, centerLat: 999, zoom: 99 },
      interaction: {},
      scatter: { minSize: 999, maxSize: -1 },
      flight: { lineWidth: 99 },
    });
    expect(n.base.layerType).toBe('vec');
    expect(n.base.filterTheme).toBe('dark-tech');
    expect(n.center.centerLng).toBe(180);
    expect(n.center.centerLat).toBe(85);
    expect(n.center.zoom).toBe(18);
    expect(n.scatter.minSize).toBe(60);
    expect(n.scatter.maxSize).toBe(4);
    expect(n.flight.lineWidth).toBe(10);
  });

  it('空输入回落全部默认', () => {
    const n = normalizeTiandituOption(undefined);
    expect(n.base).toEqual({ layerType: 'vec', filterTheme: 'dark-tech', showAnnotation: true });
    expect(n.center.zoom).toBe(4);
    expect(n.interaction).toEqual({ draggable: true, zoomable: true });
    expect(n.scatter.show).toBe(true);
    expect(n.flight.lineColor).toBe('rgba(0, 242, 254, 0.4)');
  });
});
