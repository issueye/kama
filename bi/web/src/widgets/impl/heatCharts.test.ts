/** M61 热力图与散点数值坐标轴单测：新数据形态适配器、option 构造、normalize 钳制 */
import { describe, expect, it } from 'vitest';
import type { QueryResult } from '@/types/dataset';
import { buildHeatOption, buildPointScatterOption } from './chartBase';
import { heatmapDef, normalizeHeatmapChart } from './heatmap';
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

/** 二维类目 + 数值列（heat 形态标准输入） */
const grid = query(
  [
    { name: 'day', label: '星期', dataType: 'STRING' },
    { name: 'slot', label: '时段', dataType: 'STRING' },
    { name: 'count', label: '人次', dataType: 'NUMBER' },
  ],
  [
    { day: '周一', slot: '上午', count: 10 },
    { day: '周二', slot: '上午', count: 20 },
    { day: '周一', slot: '下午', count: 30 },
    { day: '周一', slot: '上午', count: 40 }, // 与第 1 行同格 → 取均值 25
  ],
);

/** 双数值列（point 形态标准输入） */
const xy = query(
  [
    { name: 'height', label: '身高', dataType: 'NUMBER' },
    { name: 'weight', label: '体重', dataType: 'NUMBER' },
  ],
  [
    { height: 170, weight: 65 },
    { height: 180, weight: 78 },
    { height: 160, weight: 52 },
  ],
);

describe('heatmap 热力图', () => {
  it('物料规格：type/label/group 与三槽位（xField/yField/valueField）', () => {
    expect(heatmapDef.type).toBe('heatmap');
    expect(heatmapDef.label).toBe('热力图');
    expect(heatmapDef.group).toBe('chart');
    expect(heatmapDef.slots.map((s) => s.key)).toEqual(['xField', 'yField', 'valueField']);
    expect(heatmapDef.defaults().option).toHaveProperty('chart.showValue', false);
    expect(heatmapDef.defaults().option).toHaveProperty('chart.cellBorder', 1);
  });

  it('toChartData → heat 形态：两维类目轴去重、同格取均值', () => {
    const data = toChartData(grid, 'heatmap', { xField: 'day', yField: 'slot', valueField: 'count' });
    expect(data.kind).toBe('heat');
    if (data.kind !== 'heat') return;
    expect(data.xCats).toEqual(['周一', '周二']);
    expect(data.yCats).toEqual(['上午', '下午']);
    const c00 = data.cells.find((c) => c.x === 0 && c.y === 0);
    expect(c00?.value).toBe(25); // (10 + 40) / 2
  });

  it('零配置：未显式映射时自动选维/度量列', () => {
    const data = toChartData(grid, 'heatmap');
    expect(data.kind === 'heat' && data.cells.length).toBe(3);
    expect(data.kind === 'heat' && data.xCats.length).toBe(2);
    expect(data.kind === 'heat' && data.yCats.length).toBe(2);
  });

  it('buildHeatOption 产出双类目轴 + 连续色带 + heat 系列', () => {
    const data = toChartData(grid, 'heatmap') as Extract<ReturnType<typeof toChartData>, { kind: 'heat' }>;
    const opt = buildHeatOption(data, 'dark', { showValue: true, cellBorder: 2 }) as Record<string, unknown>;
    expect((opt.xAxis as Record<string, unknown>).type).toBe('category');
    expect((opt.yAxis as Record<string, unknown>).type).toBe('category');
    const vm = opt.visualMap as Record<string, unknown>;
    expect(vm.type).toBe('continuous');
    expect(Array.isArray((vm.inRange as Record<string, unknown>).color)).toBe(true);
    const s = (opt.series as Array<Record<string, unknown>>)[0]!;
    expect(s.type).toBe('heatmap');
    expect((s.label as Record<string, unknown>).show).toBe(true);
    expect((s.itemStyle as Record<string, unknown>).borderWidth).toBe(2);
  });
});

describe('scatter 数值坐标轴模式', () => {
  it('toChartData → point 形态：双数值列时输出真实坐标对', () => {
    const data = toChartData(xy, 'scatter', { xField: 'height', yField: 'weight' });
    expect(data.kind).toBe('point');
    if (data.kind !== 'point') return;
    expect(data.xName).toBe('身高');
    expect(data.yName).toBe('体重');
    expect(data.groups[0]?.points).toEqual([
      [170, 65],
      [180, 78],
      [160, 52],
    ]);
  });

  it('非双数值映射（类目 X）保持既有 series 形态，零回归', () => {
    const data = toChartData(grid, 'scatter', { xField: 'day', valueFields: ['count'] });
    expect(data.kind).toBe('series');
  });

  it('buildPointScatterOption 产出双 value 轴 + scatter 系列 + 轴名', () => {
    const data = toChartData(xy, 'scatter', { xField: 'height', yField: 'weight' }) as Extract<
      ReturnType<typeof toChartData>,
      { kind: 'point' }
    >;
    const opt = buildPointScatterOption(data, 'dark', { symbolSize: 14 }) as Record<string, unknown>;
    expect((opt.xAxis as Record<string, unknown>).type).toBe('value');
    expect((opt.xAxis as Record<string, unknown>).name).toBe('身高');
    const s = (opt.series as Array<Record<string, unknown>>)[0]!;
    expect(s.type).toBe('scatter');
    expect(s.symbolSize).toBe(14);
    expect(s.data).toEqual([
      [170, 65],
      [180, 78],
      [160, 52],
    ]);
  });
});

describe('normalizeHeatmapChart 钳制', () => {
  it('cellBorder 钳制 0~4、颜色仅接受 hex、布尔归一', () => {
    expect(normalizeHeatmapChart(undefined)).toEqual({
      showValue: false,
      colorLow: '#0b2a4a',
      colorHigh: '#22c55e',
      yReverse: false,
      cellBorder: 1,
    });
    expect(normalizeHeatmapChart({ cellBorder: 99 })).toMatchObject({ cellBorder: 4 });
    expect(normalizeHeatmapChart({ cellBorder: -3 })).toMatchObject({ cellBorder: 0 });
    expect(normalizeHeatmapChart({ colorLow: 'javascript:alert(1)' })).toMatchObject({ colorLow: '#0b2a4a' });
    expect(normalizeHeatmapChart({ colorHigh: '#abc' })).toMatchObject({ colorHigh: '#abc' });
  });
});
