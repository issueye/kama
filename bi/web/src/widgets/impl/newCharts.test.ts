/** M60 第二档新图表组件（scatter / treemap / sunburst）单测：defaults 完整性、normalize 钳制、渲染构造、适配器路由 */
import { describe, expect, it } from 'vitest';
import type { QueryResult } from '@/types/dataset';
import { buildSeriesOption, scatterSymbolSize } from './chartBase';
import { normalizeTreemapOption, treemapDef } from './treemap';
import { normalizeSunburstOption, sunburstDef } from './sunburst';
import { scatterDef } from './scatter';
import { toChartData } from '../adapters/toChartData';

const query = (columns: QueryResult['columns'], rows: QueryResult['rows']): QueryResult => ({
  datasetId: 1,
  columns,
  rows,
  total: rows.length,
  truncated: false,
  elapsedMs: 1,
  refreshedAt: '2026-01-01T00:00:00Z',
  fromCache: false,
});

const itemsQuery = query(
  [
    { name: 'name', label: '', dataType: 'STRING' },
    { name: 'value', label: '', dataType: 'NUMBER' },
  ],
  [
    { name: '华东', value: 320 },
    { name: '华北', value: 240 },
  ],
);

describe('scatter 散点图', () => {
  it('物料规格完整：type/label/group/slots 与静态默认数据', () => {
    expect(scatterDef.type).toBe('scatter');
    expect(scatterDef.label).toBe('散点图');
    expect(scatterDef.group).toBe('chart');
    expect(scatterDef.slots.map((s) => s.key)).toEqual(['xField', 'yField', 'valueFields', 'seriesField']);
    const defaults = scatterDef.defaults();
    expect(defaults.option).toHaveProperty('chart.symbolSize', 12);
    expect(defaults.option).toHaveProperty('chart.showLegend', true);
    expect(defaults.dataConfig).toHaveProperty('kind', 'static');
  });

  it('scatterSymbolSize 钳制：缺省 12、下限 2、上限 40', () => {
    expect(scatterSymbolSize(undefined)).toBe(12);
    expect(scatterSymbolSize({ symbolSize: 0 })).toBe(2);
    expect(scatterSymbolSize({ symbolSize: 99 })).toBe(40);
    expect(scatterSymbolSize({ symbolSize: 20 })).toBe(20);
    expect(scatterSymbolSize({ symbolSize: '8' })).toBe(12);
  });

  it('buildSeriesOption 的 scatter 分支产出散点系列且不动类目轴', () => {
    const opt = buildSeriesOption(
      { kind: 'series', categories: ['a', 'b'], series: [{ name: 's1', data: [1, 2] }] },
      'dark',
      'scatter',
      { symbolSize: 20, showLegend: true },
    ) as Record<string, unknown>;
    const series = (opt.series as Array<Record<string, unknown>>)[0]!;
    expect(series.type).toBe('scatter');
    expect(series.symbolSize).toBe(20);
    expect((opt.xAxis as Record<string, unknown>).type).toBe('category');
  });

  it('toChartData 对 scatter 复用 series 形态（类目 + 多系列）', () => {
    const data = toChartData(itemsQuery, 'scatter', { xField: 'name', valueFields: ['value'] });
    expect(data).toEqual({
      kind: 'series',
      categories: ['华东', '华北'],
      series: [{ name: 'value', data: [320, 240] }],
    });
  });
});

describe('treemap 矩形树图', () => {
  it('defaults 显式声明渲染消费字段', () => {
    expect(treemapDef.type).toBe('treemap');
    const option = treemapDef.defaults().option;
    expect(option).toMatchObject({ showName: true, showValue: false, gap: 2, roam: false });
  });

  it('normalizeTreemapOption：gap 钳制 1~8、布尔默认方向归一', () => {
    expect(normalizeTreemapOption(undefined)).toEqual({ showName: true, showValue: false, gap: 2, roam: false });
    expect(normalizeTreemapOption({ gap: 99 })).toMatchObject({ gap: 8 });
    expect(normalizeTreemapOption({ gap: 0 })).toMatchObject({ gap: 1 });
    expect(normalizeTreemapOption({ gap: 'x' })).toMatchObject({ gap: 2 });
    expect(normalizeTreemapOption({ showName: false, showValue: true, roam: true })).toMatchObject({
      showName: false,
      showValue: true,
      roam: true,
    });
  });

  it('toChartData 对 treemap 返回 items 形态', () => {
    expect(toChartData(itemsQuery, 'treemap', { nameField: 'name', valueField: 'value' })).toEqual({
      kind: 'items',
      items: [
        { name: '华东', value: 320 },
        { name: '华北', value: 240 },
      ],
    });
  });
});

describe('sunburst 旭日图', () => {
  it('defaults 显式声明渲染消费字段', () => {
    expect(sunburstDef.type).toBe('sunburst');
    const option = sunburstDef.defaults().option;
    expect(option).toMatchObject({ showName: true, showValue: false, sort: 'desc' });
  });

  it('normalizeSunburstOption：sort 枚举白名单 + 布尔归一', () => {
    expect(normalizeSunburstOption(undefined)).toEqual({ showName: true, showValue: false, sort: 'desc' });
    expect(normalizeSunburstOption({ sort: 'asc' })).toMatchObject({ sort: 'asc' });
    expect(normalizeSunburstOption({ sort: 'none' })).toMatchObject({ sort: 'none' });
    expect(normalizeSunburstOption({ sort: 'bogus' })).toMatchObject({ sort: 'desc' });
    expect(normalizeSunburstOption({ showValue: true })).toMatchObject({ showValue: true });
  });

  it('toChartData 对 sunburst 返回 items 形态', () => {
    expect(toChartData(itemsQuery, 'sunburst', { nameField: 'name', valueField: 'value' })).toEqual({
      kind: 'items',
      items: [
        { name: '华东', value: 320 },
        { name: '华北', value: 240 },
      ],
    });
  });
});
