import { describe, expect, it } from 'vitest';
import {
  DECORATION_STYLES,
  flipTransform,
  hazardBackground,
  hazardPeriod,
  hazardStripeWidth,
  pulseDelay,
  segmentOpacity,
} from './index';

describe('decoration 纯函数', () => {
  it('segmentOpacity：首段为 1，向尾段线性衰减到 floor', () => {
    expect(segmentOpacity(0, 8)).toBe(1);
    expect(segmentOpacity(7, 8)).toBe(0.15);
    // 单调不增
    const seq = Array.from({ length: 8 }, (_, i) => segmentOpacity(i, 8));
    for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeLessThanOrEqual(seq[i - 1]!);
  });

  it('segmentOpacity：单段恒为 1，自定义 floor 生效', () => {
    expect(segmentOpacity(0, 1)).toBe(1);
    expect(segmentOpacity(2, 5, 0.5)).toBe(0.75);
  });

  it('hazardStripeWidth：厚度一半且下限 4px', () => {
    expect(hazardStripeWidth(20)).toBe(10);
    expect(hazardStripeWidth(4)).toBe(4);
    expect(hazardStripeWidth(2)).toBe(4);
  });

  it('hazardBackground：包含主副色与角度，方向切换角度', () => {
    const h = hazardBackground('#4dd0e1', '#0284c7', 12, 'horizontal');
    expect(h).toContain('45deg');
    expect(h).toContain('#4dd0e1');
    expect(h).toContain('repeating-linear-gradient');
    const v = hazardBackground('#4dd0e1', '#0284c7', 12, 'vertical');
    expect(v).toContain('-45deg');
  });

  it('hazardPeriod：返回正整数且随厚度单调不减', () => {
    const p8 = hazardPeriod(8);
    const p16 = hazardPeriod(16);
    expect(p8).toBeGreaterThan(0);
    expect(Number.isInteger(p8)).toBe(true);
    expect(p16).toBeGreaterThanOrEqual(p8);
  });

  it('pulseDelay：按步长线性错峰', () => {
    expect(pulseDelay(0)).toBe(0);
    expect(pulseDelay(3, 90)).toBe(270);
  });

  it('DECORATION_STYLES：8 款且 key 唯一', () => {
    expect(DECORATION_STYLES).toHaveLength(8);
    const keys = DECORATION_STYLES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('decoration 镜像翻转', () => {
  it('flipTransform：左右/上下/双向映射对应 transform', () => {
    expect(flipTransform('horizontal')).toBe('scaleX(-1)');
    expect(flipTransform('vertical')).toBe('scaleY(-1)');
    expect(flipTransform('both')).toBe('scale(-1, -1)');
  });

  it('flipTransform：none / 缺失 / 脏数据安全回落 undefined（不翻转）', () => {
    expect(flipTransform('none')).toBeUndefined();
    expect(flipTransform(undefined)).toBeUndefined();
    expect(flipTransform('mirror')).toBeUndefined();
    expect(flipTransform(123)).toBeUndefined();
  });
});
