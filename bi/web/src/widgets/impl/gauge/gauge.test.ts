import { describe, expect, it } from 'vitest';
import { clampArcDegrees, clampGaugeRadius } from './index';

describe('gauge 弧度/半径纯函数', () => {
  it('clampArcDegrees：钳制 90~360，非法回落缺省 270', () => {
    expect(clampArcDegrees(undefined)).toBe(270);
    expect(clampArcDegrees('abc')).toBe(270);
    expect(clampArcDegrees(0)).toBe(270);
    expect(clampArcDegrees(89)).toBe(90);
    expect(clampArcDegrees(361)).toBe(360);
    expect(clampArcDegrees(120.6)).toBe(121);
    expect(clampArcDegrees(220)).toBe(220);
    expect(clampArcDegrees(360)).toBe(360);
  });

  it('clampArcDegrees：历史 shape=semi 映射 220°（存量数据兼容）', () => {
    expect(clampArcDegrees(undefined, 'semi')).toBe(220);
    expect(clampArcDegrees(undefined, 'full')).toBe(270);
    // 新值优先于旧形状
    expect(clampArcDegrees(300, 'semi')).toBe(300);
  });

  it('clampGaugeRadius：钳制 60~95%，非法回落 85', () => {
    expect(clampGaugeRadius(undefined)).toBe(85);
    expect(clampGaugeRadius('abc')).toBe(85);
    expect(clampGaugeRadius(0)).toBe(85);
    expect(clampGaugeRadius(50)).toBe(60);
    expect(clampGaugeRadius(99)).toBe(95);
    expect(clampGaugeRadius(72)).toBe(72);
  });
});