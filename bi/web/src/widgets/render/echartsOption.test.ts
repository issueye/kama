/**
 * ECharts option 等价判定单测（M36）：拦住无关重渲染引发的 setOption 风暴。
 */
import { describe, expect, it } from 'vitest';
import { isSameOption } from './echartsOption';

describe('isSameOption', () => {
  it('结构相同的两个新对象判定为相等', () => {
    const a = { series: [{ type: 'bar', data: [1, 2, 3] }], legend: { show: true } };
    const b = { series: [{ type: 'bar', data: [1, 2, 3] }], legend: { show: true } };
    expect(isSameOption(a, b)).toBe(true);
  });

  it('数据变化判定为不等', () => {
    const a = { series: [{ data: [1, 2, 3] }] };
    const b = { series: [{ data: [1, 2, 4] }] };
    expect(isSameOption(a, b)).toBe(false);
  });

  it('数组长度变化判定为不等', () => {
    expect(isSameOption({ series: [{ data: [1] }] }, { series: [{ data: [1] }, { data: [2] }] })).toBe(false);
  });

  it('键增减判定为不等', () => {
    expect(isSameOption({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(isSameOption({ a: 1, b: undefined }, { a: 1 })).toBe(false);
  });

  it('函数按引用比较：同引用相等，换新引用不等', () => {
    const fn = (): string => 'x';
    expect(isSameOption({ formatter: fn }, { formatter: fn })).toBe(true);
    expect(isSameOption({ formatter: () => 'x' }, { formatter: () => 'x' })).toBe(false);
  });

  it('null 与对象、数组与对象不混判', () => {
    expect(isSameOption({ a: null }, { a: {} })).toBe(false);
    expect(isSameOption({ a: [] }, { a: {} })).toBe(false);
    expect(isSameOption(null, null)).toBe(true);
  });

  it('超过深度上限时保守判定为不等（宁可多刷不可漏刷）', () => {
    const deep = (depth: number): unknown => (depth === 0 ? 1 : { next: deep(depth - 1) });
    expect(isSameOption(deep(20), deep(20))).toBe(false);
  });
});
