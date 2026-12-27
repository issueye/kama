/** renderTemplate 单测：{field} 点路径插值（M26 text 组件级 jsonPath） */
import { describe, expect, it } from 'vitest';
import { extractValuePaths, getPathValue, renderTemplate } from './template';

describe('renderTemplate', () => {
  const row = {
    'start.metric': 'Stars 关注度',
    'start.count': 1024,
    months: ['1月', '2月'],
    nested: { keep: { deep: 7 } },
    trend: [{ v: 100 }, { v: 200 }],
    flag: true,
  };

  it('单字段插值：标量经 formatCellValue 格式化', () => {
    expect(renderTemplate('关注 {start.metric}：{start.count}', row)).toBe('关注 Stars 关注度：1,024');
  });

  it('点路径穿入嵌套对象，数字段穿入数组下标', () => {
    expect(renderTemplate('deep={nested.keep.deep} t0={trend.0.v} t1={trend.1.v}', row)).toBe('deep=7 t0=100 t1=200');
  });

  it('复合叶值以 JSON 文本展示，布尔转中文', () => {
    expect(renderTemplate('m={months} f={flag}', row)).toBe('m=["1月","2月"] f=是');
  });

  it('无数据行返回空串（加载中不闪现占位符）', () => {
    expect(renderTemplate('关注 {start.count}', null)).toBe('');
    expect(renderTemplate('关注 {start.count}', undefined)).toBe('');
  });

  it('字段缺失时保留 {path} 字面量（配置错误可见）', () => {
    expect(renderTemplate('x={nope} y={start.count}', row)).toBe('x={nope} y=1,024');
  });

  it('无占位符的模板原样输出', () => {
    expect(renderTemplate('纯文本 {not-a-field} 保持', row)).toBe('纯文本 {not-a-field} 保持');
  });
});

describe('extractValuePaths', () => {
  it('嵌套对象展开为点路径叶，数组与标量都是叶子（与后端扁平化语义一致）', () => {
    expect(extractValuePaths({ label: '总销售额', value: 20250, meta: { unit: '元', tags: ['a', 'b'] } })).toEqual([
      'label',
      'value',
      'meta.unit',
      'meta.tags',
    ]);
  });

  it('对象数组能够提取元素属性路径', () => {
    expect(extractValuePaths([{ month: '1月', sales: 100 }, { month: '2月', sales: 200 }])).toEqual([
      'month',
      'sales',
    ]);
  });

  it('深度与数量封顶；根标量/数组返回空', () => {
    expect(extractValuePaths({ a: { b: { c: { d: { e: { f: 1 } } } } } })).toEqual(['a.b.c.d.e.f']);
    // 第 7 层对象被剪枝，不产生叶路径
    expect(extractValuePaths({ a: { b: { c: { d: { e: { f: { g: 1 } } } } } } })).toEqual([]);
    expect(extractValuePaths(42)).toEqual([]);
    expect(extractValuePaths([1, 2])).toEqual([]);
  });
});

describe('getPathValue jsonPath 提取', () => {
  const data = {
    code: 200,
    data: {
      list: [
        { id: 1, city: '北京', amount: 320 },
        { id: 2, city: '上海', amount: 280 },
        { id: 3, city: '广州', amount: 210 },
      ],
      total: 810,
    },
  };

  it('支持逐层对象点路径', () => {
    expect(getPathValue(data, 'data.total')).toBe(810);
    expect(getPathValue(data, 'code')).toBe(200);
  });

  it('支持数组通配提取成序列数组', () => {
    expect(getPathValue(data, 'data.list[*].city')).toEqual(['北京', '上海', '广州']);
    expect(getPathValue(data, 'data.list.amount')).toEqual([320, 280, 210]);
  });

  it('支持数组数字索引提取单项', () => {
    expect(getPathValue(data, 'data.list.0.city')).toBe('北京');
    expect(getPathValue(data, 'data.list[1].city')).toBe('上海');
  });
});
