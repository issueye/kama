/**
 * applyFieldConfig / effectiveRules 单测：数据集组件字段控制内核（M37）。
 */
import { describe, expect, it } from 'vitest';
import type { QueryResult } from '@/types/dataset';
import { applyFieldConfig, effectiveRules, type DatasetFieldRule } from './fieldConfig';

const makeResult = (): QueryResult => ({
  datasetId: 1,
  columns: [
    { name: 'dept', label: '科室', dataType: 'STRING' },
    { name: 'amount', label: '金额', dataType: 'NUMBER' },
    { name: 'month', label: '月份', dataType: 'TIME' },
  ],
  rows: [
    { dept: '内科', amount: 120, month: '2026-01' },
    { dept: '外科', amount: 80, month: '2026-01' },
  ],
  total: 2,
  truncated: false,
  elapsedMs: 5,
  refreshedAt: '2026-09-02T00:00:00Z',
  fromCache: false,
});

describe('applyFieldConfig · 字段变换', () => {
  it('rules 为空时原结果引用透传（零开销）', () => {
    const r = makeResult();
    expect(applyFieldConfig(r, undefined)).toBe(r);
    expect(applyFieldConfig(r, [])).toBe(r);
  });

  it('按 rules 顺序重排列，且不动行数据', () => {
    const rules: DatasetFieldRule[] = [{ name: 'month' }, { name: 'dept' }, { name: 'amount' }];
    const out = applyFieldConfig(makeResult(), rules);
    expect(out.columns.map((c) => c.name)).toEqual(['month', 'dept', 'amount']);
    expect(out.rows).toEqual(makeResult().rows);
    expect(out.total).toBe(2);
    expect(out.elapsedMs).toBe(5);
  });

  it('别名覆盖 label；空串/缺省回落原 label', () => {
    const rules: DatasetFieldRule[] = [
      { name: 'dept', label: '就诊科室' },
      { name: 'amount', label: '' },
      { name: 'month' },
    ];
    const out = applyFieldConfig(makeResult(), rules);
    expect(out.columns.find((c) => c.name === 'dept')?.label).toBe('就诊科室');
    expect(out.columns.find((c) => c.name === 'amount')?.label).toBe('金额');
    expect(out.columns.find((c) => c.name === 'month')?.label).toBe('月份');
  });

  it('隐藏列从 columns 与 rows 行键中同时剔除', () => {
    const rules: DatasetFieldRule[] = [
      { name: 'dept' },
      { name: 'amount', hidden: true },
      { name: 'month' },
    ];
    const out = applyFieldConfig(makeResult(), rules);
    expect(out.columns.map((c) => c.name)).toEqual(['dept', 'month']);
    expect(out.rows.every((row) => !('amount' in row) && 'dept' in row && 'month' in row)).toBe(true);
  });

  it('全部列隐藏时返回 0 列合法结果', () => {
    const rules: DatasetFieldRule[] = [
      { name: 'dept', hidden: true },
      { name: 'amount', hidden: true },
      { name: 'month', hidden: true },
    ];
    const out = applyFieldConfig(makeResult(), rules);
    expect(out.columns).toEqual([]);
    expect(out.rows.every((row) => Object.keys(row).length === 0)).toBe(true);
  });

  it('结果集新增的未知列按原顺序追加尾部，rules 中不存在的列被忽略', () => {
    const r = makeResult();
    r.columns.push({ name: 'extra', label: '新增', dataType: 'STRING' });
    const rules: DatasetFieldRule[] = [
      { name: 'amount' },
      { name: 'dept' },
      { name: 'ghost' }, // 数据集中已不存在
    ];
    const out = applyFieldConfig(r, rules);
    expect(out.columns.map((c) => c.name)).toEqual(['amount', 'dept', 'month', 'extra']);
  });

  it('rules 重复引用同一列只生效一次', () => {
    const rules: DatasetFieldRule[] = [
      { name: 'dept' },
      { name: 'dept', label: '重复' },
      { name: 'amount' },
    ];
    const out = applyFieldConfig(makeResult(), rules);
    expect(out.columns.map((c) => c.name)).toEqual(['dept', 'amount', 'month']);
    expect(out.columns[0]?.label).toBe('科室');
  });

  it('列集合未变化时不重建行对象（引用保持，下游 memo 友好）', () => {
    const r = makeResult();
    const out = applyFieldConfig(r, [{ name: 'month' }, { name: 'dept' }, { name: 'amount' }]);
    expect(out.rows[0]).toBe(r.rows[0]);
  });
});

describe('applyFieldConfig · 数组拆分为多列（M62）', () => {
  const arrResult = (): QueryResult => ({
    datasetId: 1,
    columns: [
      { name: 'dept', label: '科室', dataType: 'STRING' },
      { name: 'resData', label: '结果', dataType: 'ARRAY' },
    ],
    rows: [
      { dept: '内科', resData: [120, 200, 150] },
      { dept: '外科', resData: [80, 90] },
      { dept: '儿科', resData: null },
    ],
    total: 3,
    truncated: false,
    elapsedMs: 1,
    refreshedAt: 'x',
    fromCache: false,
  });

  it('数组按索引展开为 _1.._k，k 取最长数组长度，缺位补 null，源列移除', () => {
    const out = applyFieldConfig(arrResult(), [
      { name: 'dept' },
      { name: 'resData', split: { mode: 'array-by-index' } },
    ]);
    expect(out.columns.map((c) => c.name)).toEqual(['dept', 'resData_1', 'resData_2', 'resData_3']);
    // 派生列 label：原 label + 空格 + 序号
    expect(out.columns[1]?.label).toBe('结果 1');
    // 缺位补 null（外科第3项、儿科全 null）
    expect(out.rows[1]).toEqual({ dept: '外科', resData_1: 80, resData_2: 90, resData_3: null });
    expect(out.rows[2]).toEqual({ dept: '儿科', resData_1: null, resData_2: null, resData_3: null });
  });

  it('派生列类型：全数值→NUMBER，混入非数→STRING', () => {
    const mixed: QueryResult = {
      ...arrResult(),
      columns: [arrResult().columns[1]!],
      rows: [{ resData: [1, 2, 3] }, { resData: [4, 'x', 6] }],
    };
    const out = applyFieldConfig(mixed, [{ name: 'resData', split: { mode: 'array-by-index' } }]);
    expect(out.columns[0]?.dataType).toBe('NUMBER');
    expect(out.columns[1]?.dataType).toBe('STRING');
    expect(out.columns[2]?.dataType).toBe('NUMBER');
  });

  it('limit 限制最大拆分列数', () => {
    const out = applyFieldConfig(
      { ...arrResult(), rows: [{ dept: 'a', resData: [1, 2, 3, 4, 5] }] },
      [{ name: 'dept', hidden: true }, { name: 'resData', split: { mode: 'array-by-index', limit: 2 } }],
    );
    expect(out.columns.map((c) => c.name)).toEqual(['resData_1', 'resData_2']);
  });

  it('隐藏源列时不产出任何派生列', () => {
    const out = applyFieldConfig(arrResult(), [
      { name: 'dept' },
      { name: 'resData', hidden: true, split: { mode: 'array-by-index' } },
    ]);
    expect(out.columns.map((c) => c.name)).toEqual(['dept']);
    expect(out.rows.every((r) => !('resData_1' in r))).toBe(true);
  });

  it('无 split 配置时行为与 M37 完全一致（数组列原样保留）', () => {
    const r = arrResult();
    const out = applyFieldConfig(r, [{ name: 'dept' }, { name: 'resData' }]);
    expect(out.columns.map((c) => c.name)).toEqual(['dept', 'resData']);
    expect(out.rows[0]?.resData).toEqual([120, 200, 150]);
  });
});

describe('effectiveRules · 面板有效规则推导', () => {
  it('rules 顺序在前，数据集新增字段追加尾部', () => {
    const out = effectiveRules(
      ['dept', 'amount', 'month', 'extra'],
      [{ name: 'month', label: '月份别名' }, { name: 'dept' }],
    );
    expect(out.map((r) => r.name)).toEqual(['month', 'dept', 'amount', 'extra']);
    expect(out[0]).toEqual({ name: 'month', label: '月份别名' });
    expect(out[2]).toEqual({ name: 'amount' });
  });

  it('过滤已不存在的字段并去重', () => {
    const out = effectiveRules(
      ['a', 'b'],
      [{ name: 'ghost' }, { name: 'b' }, { name: 'b', hidden: true }],
    );
    expect(out.map((r) => r.name)).toEqual(['b', 'a']);
    expect(out[0]?.hidden).toBeUndefined();
  });

  it('无 rules 时按数据集原始字段顺序生成默认规则', () => {
    expect(effectiveRules(['x', 'y'], undefined)).toEqual([{ name: 'x' }, { name: 'y' }]);
  });
});
