/** 复合图表组件单测（M59）：逐系列默认分配、用户配置覆盖、归一化通道 */
import { describe, expect, it } from 'vitest';
import type { QueryResult } from '@/types/dataset';
import { comboDef, resolveComboSeriesConfigs } from './index';
import { toChartData } from '@/widgets/adapters/toChartData';

describe('resolveComboSeriesConfigs（M59 复合图表）', () => {
  it('默认分配：第 1 系列柱/左轴，第 2 系列线/右轴', () => {
    const out = resolveComboSeriesConfigs(['销售额', '利润率']);
    expect(out[0]).toMatchObject({ name: '销售额', type: 'bar', yAxisIndex: 0 });
    expect(out[1]).toMatchObject({ name: '利润率', type: 'line', yAxisIndex: 1 });
  });

  it('超出两列的其余系列回落柱/左轴', () => {
    const out = resolveComboSeriesConfigs(['a', 'b', 'c', 'd']);
    expect(out.map((c) => c.type)).toEqual(['bar', 'line', 'bar', 'bar']);
    expect(out.every((c) => c.yAxisIndex === 0 || c.yAxisIndex === 1)).toBe(true);
  });

  it('用户配置按下标覆盖默认，name 恒取数据系列名', () => {
    const out = resolveComboSeriesConfigs(['销售额', '利润率'], [
      { type: 'line', yAxisIndex: 1 },
      { type: 'bar', yAxisIndex: 0, color: '#ff8800' },
    ]);
    expect(out[0]).toMatchObject({ name: '销售额', type: 'line', yAxisIndex: 1 });
    expect(out[1]).toMatchObject({ name: '利润率', type: 'bar', yAxisIndex: 0, color: '#ff8800' });
  });

  it('空系列名 → 空配置', () => {
    expect(resolveComboSeriesConfigs([], [{ type: 'line' }])).toEqual([]);
  });
});

describe('comboDef 规格与归一化', () => {
  it('defaults：双轴开启、静态示例含 2 个系列', () => {
    const d = comboDef.defaults();
    expect(d.option.chart).toMatchObject({ showYAxis2: true, showLegend: true });
    const v = d.dataConfig as { kind: 'static'; value: { series: unknown[] } };
    expect(v.value.series.length).toBe(2);
  });

  it('toChartData combo 与 line 同构走 series', () => {
    const q: QueryResult = {
      datasetId: 1,
      columns: [
        { name: 'm', label: '月', dataType: 'STRING' },
        { name: 'v', label: '值', dataType: 'NUMBER' },
      ],
      rows: [{ m: '1月', v: 5 }],
      total: 1,
      truncated: false,
      elapsedMs: 1,
      refreshedAt: '2026-01-01T00:00:00Z',
      fromCache: false,
    };
    const mapping = { xField: 'm', valueFields: ['v'] };
    expect(toChartData(q, 'combo', mapping).kind).toBe('series');
    expect(toChartData(q, 'combo', mapping)).toEqual(toChartData(q, 'line', mapping));
  });
});
