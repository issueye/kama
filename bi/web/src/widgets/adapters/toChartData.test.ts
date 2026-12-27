/** toChartData 适配器单测（DOC-03 §11：各形态正常 + 缺列 + 空行） */
import { describe, expect, it } from 'vitest';
import type { QueryResult } from '@/types/dataset';
import { staticToChartData, toChartData } from './toChartData';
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

const sales = query(
  [
    { name: 'month', label: '月份', dataType: 'STRING' },
    { name: 'amount', label: '金额', dataType: 'NUMBER' },
    { name: 'cost', label: '成本', dataType: 'NUMBER' },
  ],
  [
    { month: '1月', amount: 100, cost: 60 },
    { month: '2月', amount: 200, cost: 90 },
  ],
);

describe('toChartData → series（line/bar）', () => {
  it('默认取全部 NUMBER 列为系列', () => {
    const data = toChartData(sales, 'line');
    expect(data).toEqual({
      kind: 'series',
      categories: ['1月', '2月'],
      series: [
        { name: 'amount', data: [100, 200] },
        { name: 'cost', data: [60, 90] },
      ],
    });
  });
  it('显式 valueFields 只取映射列', () => {
    const data = toChartData(sales, 'bar', { valueFields: ['cost'] });
    expect(data.kind === 'series' && data.series).toEqual([{ name: 'cost', data: [60, 90] }]);
  });
  it('seriesField 拆分系列', () => {
    const q = query(
      [
        { name: 'month', label: '', dataType: 'STRING' },
        { name: 'region', label: '', dataType: 'STRING' },
        { name: 'amount', label: '', dataType: 'NUMBER' },
      ],
      [
        { month: '1月', region: '华东', amount: 1 },
        { month: '1月', region: '华北', amount: 2 },
        { month: '2月', region: '华东', amount: 3 },
      ],
    );
    const data = toChartData(q, 'line', { seriesField: 'region', valueField: 'amount' });
    expect(data).toEqual({
      kind: 'series',
      categories: ['1月', '2月'],
      series: [
        { name: '华东', data: [1, 3] },
        { name: '华北', data: [2, 0] },
      ],
    });
  });
  it('无 NUMBER 列且无映射 → none', () => {
    const q = query([{ name: 'a', label: '', dataType: 'STRING' }], [{ a: 'x' }]);
    expect(toChartData(q, 'line')).toEqual({ kind: 'none' });
  });
});

describe('toChartData → items（pie）', () => {
  it('名称列 + 数值列逐行转换', () => {
    const data = toChartData(sales, 'pie', { nameField: 'month', valueField: 'amount' });
    expect(data).toEqual({ kind: 'items', items: [{ name: '1月', value: 100 }, { name: '2月', value: 200 }] });
  });
  it('ranking 与 pie 同构走 items（回归：ranking 曾误入 table 形态导致组件暂无数据）', () => {
    const data = toChartData(sales, 'ranking', { nameField: 'month', valueField: 'amount' });
    expect(data).toEqual({ kind: 'items', items: [{ name: '1月', value: 100 }, { name: '2月', value: 200 }] });
  });
});

describe('toChartData → stat', () => {
  it('取第一行并带 label 与 compare', () => {
    const q = query(
      [
        { name: 'label', label: '', dataType: 'STRING' },
        { name: 'total', label: '', dataType: 'NUMBER' },
        { name: 'yoy', label: '', dataType: 'NUMBER' },
      ],
      [{ label: '销售额', total: 1234, yoy: 12.5 }],
    );
    expect(toChartData(q, 'stat', { valueField: 'total', labelField: 'label', compareField: 'yoy' })).toEqual({
      kind: 'stat',
      label: '销售额',
      value: 1234,
      compare: 12.5,
    });
  });
  it('空行 → none', () => {
    expect(toChartData(query(sales.columns, []), 'stat')).toEqual({ kind: 'none' });
  });
});

describe('toChartData → stat（badge-decor / title-box 槽位，M52）', () => {
  it('badge-decor：valueField 映射文本列作为徽章文本', () => {
    const q = query(
      [
        { name: 'name', label: '名称', dataType: 'STRING' },
        { name: 'statusText', label: '状态', dataType: 'STRING' },
      ],
      [{ name: '系统状态', statusText: '运行正常' }],
    );
    expect(toChartData(q, 'badge-decor', { valueField: 'statusText' })).toEqual({
      kind: 'stat',
      label: '系统状态',
      value: '运行正常',
    });
  });

  it('title-box：valueField/labelField 分别映射主副标题', () => {
    const q = query(
      [
        { name: 'title', label: '主标题', dataType: 'STRING' },
        { name: 'sub', label: '副标题', dataType: 'STRING' },
      ],
      [{ title: '销售数据中心', sub: 'SALES CENTER' }],
    );
    expect(toChartData(q, 'title-box', { valueField: 'title', labelField: 'sub' })).toEqual({
      kind: 'stat',
      label: 'SALES CENTER',
      value: '销售数据中心',
    });
  });

  it('title-box 未映射时回落 stat 形态而非 table（回归：曾落 default→table 致槽位失效）', () => {
    const q = query(
      [
        { name: 'title', label: '主标题', dataType: 'STRING' },
        { name: 'sub', label: '副标题', dataType: 'STRING' },
      ],
      [{ title: '主', sub: '副' }],
    );
    const d = toChartData(q, 'title-box');
    expect(d.kind).toBe('stat');
    expect(toChartData(q, 'badge-decor').kind).toBe('stat');
  });
});

describe('toChartData → table', () => {
  it('columns 过滤展示列', () => {
    const data = toChartData(sales, 'table', { columns: ['month'] });
    expect(data.kind === 'table' && data.columns).toEqual([{ name: 'month', label: '月份' }]);
  });
});

describe('toChartData → map (tianditu)', () => {
  it('自动识别经纬度与名称列转换为 points', () => {
    const mapQuery = query(
      [
        { name: 'city', label: '城市', dataType: 'STRING' },
        { name: 'lng', label: '经度', dataType: 'NUMBER' },
        { name: 'lat', label: '纬度', dataType: 'NUMBER' },
        { name: 'amount', label: '金额', dataType: 'NUMBER' },
      ],
      [
        { city: '北京', lng: 116.4, lat: 39.9, amount: 9820 },
        { city: '上海', lng: 121.5, lat: 31.2, amount: 12600 },
      ],
    );
    const data = toChartData(mapQuery, 'tianditu');
    expect(data).toEqual({
      kind: 'map',
      points: [
        { name: '北京', lng: 116.4, lat: 39.9, value: 9820, extra: mapQuery.rows[0] },
        { name: '上海', lng: 121.5, lat: 31.2, value: 12600, extra: mapQuery.rows[1] },
      ],
      lines: undefined,
    });
  });

  it('显式 valueField 映射决定气泡数值列（M20 回归：槽位曾是 yField 导致映射失效）', () => {
    const mapQuery = query(
      [
        { name: 'city', label: '城市', dataType: 'STRING' },
        { name: 'lng', label: '经度', dataType: 'NUMBER' },
        { name: 'lat', label: '纬度', dataType: 'NUMBER' },
        { name: 'amount', label: '金额', dataType: 'NUMBER' },
        { name: 'cnt', label: '数量', dataType: 'NUMBER' },
      ],
      [
        { city: '北京', lng: 116.4, lat: 39.9, amount: 9820, cnt: 10 },
        { city: '上海', lng: 121.5, lat: 31.2, amount: 12600, cnt: 20 },
      ],
    );
    const data = toChartData(mapQuery, 'tianditu', { valueField: 'cnt' });
    expect(data.kind === 'map' && data.points.map((p) => p.value)).toEqual([10, 20]);
  });
});

describe('staticToChartData', () => {
  it('同构转换 series/items/stat/table/map', () => {
    expect(staticToChartData({ categories: ['a'], series: [{ name: 's', data: [1] }] })).toEqual({
      kind: 'series',
      categories: ['a'],
      series: [{ name: 's', data: [1] }],
    });
    expect(staticToChartData({ items: [{ name: 'a', value: 1 }] })).toEqual({
      kind: 'items',
      items: [{ name: 'a', value: 1 }],
    });
    expect(staticToChartData({ label: 'l', value: 10, unit: '个' })).toEqual({
      kind: 'stat',
      label: 'l',
      value: 10,
      unit: '个',
    });
    expect(
      staticToChartData({
        points: [{ name: '北京', lng: 116.4, lat: 39.9, value: 100 }],
      } as any),
    ).toEqual({
      kind: 'map',
      points: [{ name: '北京', lng: 116.4, lat: 39.9, value: 100 }],
      lines: undefined,
    });
    expect(
      staticToChartData({
        label: '挂号量',
        value: 500,
        unit: '人',
        compare: 5.2,
        trend: [10, 20, 30],
      }),
    ).toEqual({
      kind: 'stat',
      label: '挂号量',
      value: 500,
      unit: '人',
      compare: 5.2,
      trend: [10, 20, 30],
    });
    expect(staticToChartData({ text: 'hello' })).toEqual({ kind: 'none' });
  });

  it('toChartData stat-card 支持 trendField 提取多行趋势', () => {
    const q = query(
      [
        { name: 'day', label: '日期', dataType: 'STRING' },
        { name: 'visits', label: '就诊量', dataType: 'NUMBER' },
        { name: 'rate', label: '增幅', dataType: 'NUMBER' },
      ],
      [
        { day: '周一', visits: 100, rate: 2.1 },
        { day: '周二', visits: 150, rate: 3.5 },
        { day: '周三', visits: 180, rate: 5.0 },
      ],
    );
    const res = toChartData(q, 'stat-card', { labelField: 'day', valueField: 'visits', compareField: 'rate', trendField: 'visits' });
    expect(res).toEqual({
      kind: 'stat',
      label: '周三',
      value: 180,
      compare: 5.0,
      trend: [100, 150, 180],
    });
  });
});

describe('多形态数据集智能适配 (Universal Normalization)', () => {
  it('对象数组 Array<Object> 自动推断并适配折线/柱状图', () => {
    const raw = [
      { month: '1月', sales: 100, profit: 30 },
      { month: '2月', sales: 150, profit: 50 },
    ];
    const data = toChartData(raw, 'bar');
    expect(data).toEqual({
      kind: 'series',
      categories: ['1月', '2月'],
      series: [
        { name: 'sales', data: [100, 150] },
        { name: 'profit', data: [30, 50] },
      ],
    });
  });

  it('二维数组（含表头）自动转换为 series', () => {
    const raw = [
      ['季度', '营收'],
      ['Q1', 300],
      ['Q2', 450],
    ];
    const data = toChartData(raw, 'line');
    expect(data).toEqual({
      kind: 'series',
      categories: ['Q1', 'Q2'],
      series: [{ name: '营收', data: [300, 450] }],
    });
  });

  it('一维纯数字标量数组自动以行号为维度渲染折线图', () => {
    const raw = [100, 200, 150, 300];
    const data = toChartData(raw, 'line');
    expect(data.kind === 'series').toBe(true);
    if (data.kind === 'series') {
      expect(data.categories).toEqual(['1', '2', '3', '4']);
      expect(data.series[0]?.data).toEqual([100, 200, 150, 300]);
    }
  });

  it('键值字典对象 Record<string, number> 自动适配为饼图 items', () => {
    const raw = { 华东: 320, 华北: 240, 华南: 180 };
    const data = toChartData(raw, 'pie');
    expect(data).toEqual({
      kind: 'items',
      items: [
        { name: '华东', value: 320 },
        { name: '华北', value: 240 },
        { name: '华南', value: 180 },
      ],
    });
  });

  it('键值字典对象 Record<string, number> 自动适配为柱状图 series', () => {
    const raw = { '1月': 100, '2月': 200, '3月': 300 };
    const data = toChartData(raw, 'bar');
    expect(data).toEqual({
      kind: 'series',
      categories: ['1月', '2月', '3月'],
      series: [{ name: '数值', data: [100, 200, 300] }],
    });
  });

  it('单记录对象自动适配为指标卡 stat', () => {
    const raw = { sales: 98000, compare: 12.5, label: '年度营收' };
    const data = toChartData(raw, 'stat');
    expect(data).toEqual({
      kind: 'stat',
      label: '年度营收',
      value: 98000,
      compare: 12.5,
    });
  });

  it('嵌套外层包装对象 { code: 0, data: [...] } 穿透解包', () => {
    const raw = {
      code: 0,
      msg: 'ok',
      data: [
        { type: 'A', count: 50 },
        { type: 'B', count: 80 },
      ],
    };
    const data = toChartData(raw, 'pie');
    expect(data).toEqual({
      kind: 'items',
      items: [
        { name: 'A', value: 50 },
        { name: 'B', value: 80 },
      ],
    });
  });

  it('纯标量数值自动适配为指标卡', () => {
    const data = toChartData(65535, 'stat');
    expect(data).toEqual({
      kind: 'stat',
      label: '核心指标',
      value: 65535,
    });
  });
});

describe('jsonPath 点路径绑定（M25：脚本嵌套对象后端扁平化为点路径叶列）', () => {
  // 模拟后端 flattenRows 输出：{ start: { metric, count }, ... } → start.count / start.metric ...
  const githubStat = query(
    [
      { name: 'forks.count', label: '', dataType: 'NUMBER' },
      { name: 'forks.metric', label: '', dataType: 'STRING' },
      { name: 'issues.count', label: '', dataType: 'NUMBER' },
      { name: 'issues.metric', label: '', dataType: 'STRING' },
      { name: 'start.count', label: '', dataType: 'NUMBER' },
      { name: 'start.metric', label: '', dataType: 'STRING' },
    ],
    [{ 'forks.count': 128, 'forks.metric': 'Forks 衍生分支', 'issues.count': 32, 'issues.metric': 'Open Issues 待办', 'start.count': 1024, 'start.metric': 'Stars 关注度' }],
  );

  it('指标卡通过点路径字段取值', () => {
    const data = toChartData(githubStat, 'stat', { labelField: 'start.metric', valueField: 'start.count' });
    expect(data).toEqual({ kind: 'stat', label: 'Stars 关注度', value: 1024 });
  });

  it('柱状图将多个点路径度量列作为系列', () => {
    const data = toChartData(githubStat, 'bar', { valueFields: ['start.count', 'forks.count'] });
    expect(data.kind === 'series' && data.series).toEqual([{ name: 'start.count', data: [1024] }, { name: 'forks.count', data: [128] }]);
  });

  it('ARRAY 叶值列不参与数值系列推断，避免 [object Object]', () => {
    const q = query(
      [
        { name: 'name', label: '', dataType: 'STRING' },
        { name: 'months', label: '', dataType: 'ARRAY' },
      ],
      [{ name: 'x', months: ['1月', '2月'] }],
    );
    expect(toChartData(q, 'line')).toEqual({ kind: 'none' });
  });

  it('显式误绑复合列 → 空态而非静默 0 系列（M26 守卫）', () => {
    const q = query(
      [
        { name: 'name', label: '', dataType: 'STRING' },
        { name: 'months', label: '', dataType: 'ARRAY' },
        { name: 'amount', label: '', dataType: 'NUMBER' },
      ],
      [{ name: 'x', months: ['1月', '2月'], amount: 1 }],
    );
    // line：valueFields 显式包含 ARRAY 列
    expect(toChartData(q, 'line', { valueFields: ['months'] })).toEqual({ kind: 'none' });
    // pie：valueField 显式 ARRAY 列
    expect(toChartData(q, 'pie', { nameField: 'name', valueField: 'months' })).toEqual({ kind: 'none' });
    // stat：valueField 显式 ARRAY 列
    expect(toChartData(q, 'stat', { valueField: 'months' })).toEqual({ kind: 'none' });
    // 地图：经度列显式 ARRAY 列
    const mapRes = toChartData(q, 'tianditu', { lngField: 'months', latField: 'amount' });
    expect(mapRes.kind === 'map' && mapRes.points).toEqual([]);
    // 正常绑定不受影响
    expect(toChartData(q, 'line', { valueFields: ['amount'] }).kind).toBe('series');
  });
});

describe('staticToChartData + mapping（M28：静态数据 jsonPath 路径选择）', () => {
  it('指标卡：valueField/labelField/compareField 按静态载荷路径取值', () => {
    const value = {
      label: '总销售额',
      metrics: { value: 20250, yoy: 12.5 },
    };
    expect(
      staticToChartData(value as never, { valueField: 'metrics.value', labelField: 'label', compareField: 'metrics.yoy' }),
    ).toEqual({ kind: 'stat', label: '总销售额', value: 20250, compare: 12.5 });
  });

  it('指标卡：未映射或路径缺失时回落固定键（零配置兜底）', () => {
    expect(staticToChartData({ label: 'L', value: 1, unit: '元' })).toEqual({ kind: 'stat', label: 'L', value: 1, unit: '元' });
    expect(staticToChartData({ label: 'L', value: 1 } as never, { valueField: 'nope.deep' })).toEqual({
      kind: 'stat',
      label: 'L',
      value: 1,
    });
  });

  it('指标卡：trendField 指向数组叶值', () => {
    const res = staticToChartData({ label: 'L', value: 1, history: [10, 20, 30] } as never, { trendField: 'history' });
    expect(res).toEqual({ kind: 'stat', label: 'L', value: 1, trend: [10, 20, 30] });
  });

  it('items：nameField/valueField 逐项路径取值', () => {
    const value = { items: [{ k: '华东', v: 320 }, { k: '华北', v: 240 }] };
    expect(staticToChartData(value as never, { nameField: 'k', valueField: 'v' })).toEqual({
      kind: 'items',
      items: [
        { name: '华东', value: 320 },
        { name: '华北', value: 240 },
      ],
    });
  });

  it('map：points 按 x/lng/lat/valueField 路径取值', () => {
    const value = {
      points: [{ city: '北京', pos: { x: 116.4, y: 39.9 }, cnt: 100 }],
    };
    const res = staticToChartData(value as never, { xField: 'city', lngField: 'pos.x', latField: 'pos.y', valueField: 'cnt' });
    expect(res).toEqual({
      kind: 'map',
      points: [{ city: '北京', pos: { x: 116.4, y: 39.9 }, cnt: 100, name: '北京', lng: 116.4, lat: 39.9, value: 100 }],
    });
  });
});

describe('手输 jsonPath 具象化（M29：映射字段不在列元数据时按路径取值）', () => {
  it('指标卡：列元数据陈旧时，手输点路径从嵌套行数据取值', () => {
    // 数据集返回嵌套对象，但 fields 元数据只有 id（未重新解析）
    const stale = query([{ name: 'id', label: '', dataType: 'NUMBER' }], [{ id: 1, start: { count: 42, metric: 'Stars' } }]);
    expect(toChartData(stale, 'stat', { valueField: 'start.count', labelField: 'start.metric' })).toEqual({
      kind: 'stat',
      label: 'Stars',
      value: 42,
    });
  });

  it('折线图：valueFields 手输路径成系列；路径无值时不产生幽灵列', () => {
    const stale = query(
      [{ name: 'month', label: '', dataType: 'STRING' }],
      [
        { month: '1月', metrics: { v: 100 } },
        { month: '2月', metrics: { v: 200 } },
      ],
    );
    const data = toChartData(stale, 'line', { xField: 'month', valueFields: ['metrics.v'] });
    expect(data).toEqual({ kind: 'series', categories: ['1月', '2月'], series: [{ name: 'metrics.v', data: [100, 200] }] });

    // 路径在所有行都取不到值 → 不补列，守卫照常回落到空态
    const missing = toChartData(stale, 'line', { xField: 'month', valueFields: ['nope.deep'] });
    expect(missing).toEqual({ kind: 'none' });
  });
});

