/** 内置图标库单测：数据完整性（离线可用性的根基）、检索、SVG/JSON 导出 */
import { describe, expect, it } from 'vitest';
import {
  ICON_CATEGORIES,
  ICON_LIBRARY,
  buildIconSvg,
  exportLibraryJson,
  getIcon,
  searchIcons,
  type IconMeta,
} from './library';

/** d 字符合法性：SVG path 里不允许出现的字符（标签/引号/脚本注入面） */
function isSafePathData(d: string): boolean {
  return !/[<>"'`{}]/.test(d) && d.length > 0;
}

describe('ICON_LIBRARY 数据完整性', () => {
  it('图标数量 ≥ 160，覆盖全部 8 个分类', () => {
    expect(ICON_LIBRARY.length).toBeGreaterThanOrEqual(160);
    const cats = new Set(ICON_LIBRARY.map((i) => i.category));
    expect(cats.size).toBe(ICON_CATEGORIES.length);
    for (const c of ICON_CATEGORIES) expect(cats.has(c.key)).toBe(true);
  });

  it('name 唯一（重复名会让图标串位）', () => {
    const names = ICON_LIBRARY.map((i) => i.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('每枚图标的 d 非空且不含非法字符', () => {
    for (const icon of ICON_LIBRARY as IconMeta[]) {
      expect(isSafePathData(icon.d), `${icon.name}: ${icon.d}`).toBe(true);
    }
  });

  it('每枚图标都有检索关键词', () => {
    for (const icon of ICON_LIBRARY) {
      expect(icon.keywords.trim().length, icon.name).toBeGreaterThan(0);
    }
  });
});

describe('getIcon / searchIcons', () => {
  it('按名精确取图，未收录返回 undefined', () => {
    expect(getIcon('chart')?.name).toBe('chart');
    expect(getIcon('no-such-icon')).toBeUndefined();
  });

  it('中文关键词可命中（如「箭头」应命中方向分类）', () => {
    const hits = searchIcons('箭头');
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.some((i) => i.name === 'arrow-up')).toBe(true);
  });

  it('英文名与分类中文均可检索', () => {
    expect(searchIcons('wifi').some((i) => i.name === 'wifi')).toBe(true);
    expect(searchIcons('天气自然').every((i) => i.category === 'weather')).toBe(true);
  });

  it('分类过滤生效；空关键词返回整类', () => {
    const all = searchIcons('', 'all');
    const weather = searchIcons('', 'weather');
    expect(all.length).toBe(ICON_LIBRARY.length);
    expect(weather.length).toBeGreaterThan(0);
    expect(weather.every((i) => i.category === 'weather')).toBe(true);
  });
});

describe('buildIconSvg / exportLibraryJson', () => {
  it('产出自包含标准 SVG（xmlns/viewBox/stroke 占位/path d）', () => {
    const svg = buildIconSvg('chart', { color: '#ff0000', strokeWidth: 1.5, size: 48 });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain('stroke="#ff0000"');
    expect(svg).toContain('stroke-width="1.5"');
    expect(svg).toContain('width="48"');
    expect(svg).toContain('<path d="');
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  it('currentColor 兜底；未知图标返回空串', () => {
    expect(buildIconSvg('chart')).toContain('stroke="currentColor"');
    expect(buildIconSvg('no-such-icon')).toBe('');
  });

  it('导出 JSON 结构稳定：app/version/count/icons 与库一致', () => {
    const first = ICON_LIBRARY[0]!;
    const parsed = JSON.parse(exportLibraryJson()) as {
      app: string;
      type: string;
      version: number;
      count: number;
      icons: Array<{ name: string; category: string; keywords: string; d: string }>;
    };
    expect(parsed.app).toBe('BI');
    expect(parsed.type).toBe('icon-library');
    expect(parsed.version).toBe(1);
    expect(parsed.count).toBe(ICON_LIBRARY.length);
    expect(parsed.icons.length).toBe(ICON_LIBRARY.length);
    expect(parsed.icons[0]).toEqual({
      name: first.name,
      category: first.category,
      keywords: first.keywords,
      d: first.d,
    });
  });
});
