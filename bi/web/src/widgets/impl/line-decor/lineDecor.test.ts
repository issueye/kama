import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LINE_DECOR_OPT,
  LINE_DECOR_STYLES,
  clampSpeed,
  clampThickness,
  dashBackground,
  dashPeriod,
  gradientBackground,
  isFlowDir,
  isReverse,
  isVertical,
  normalizeLineDecorOption,
  wavePath,
} from './index';

describe('line-decor 纯函数', () => {
  it('isVertical / isReverse：四向翻滚方向映射轴性与播放方向', () => {
    expect(isVertical('right')).toBe(false);
    expect(isVertical('left')).toBe(false);
    expect(isVertical('down')).toBe(true);
    expect(isVertical('up')).toBe(true);
    expect(isReverse('left')).toBe(true);
    expect(isReverse('up')).toBe(true);
    expect(isReverse('right')).toBe(false);
    expect(isReverse('down')).toBe(false);
  });

  it('isFlowDir：仅接受四个方向字面量', () => {
    for (const d of ['left', 'right', 'up', 'down'] as const) expect(isFlowDir(d)).toBe(true);
    expect(isFlowDir('forward')).toBe(false);
    expect(isFlowDir(123)).toBe(false);
    expect(isFlowDir(undefined)).toBe(false);
  });

  it('clampSpeed：钳制 1~12 秒，半秒步进，非法回落默认', () => {
    expect(clampSpeed(0)).toBe(DEFAULT_LINE_DECOR_OPT.speed);
    expect(clampSpeed(-5)).toBe(DEFAULT_LINE_DECOR_OPT.speed);
    expect(clampSpeed('abc')).toBe(DEFAULT_LINE_DECOR_OPT.speed);
    expect(clampSpeed(0.2)).toBe(1);
    expect(clampSpeed(99)).toBe(12);
    expect(clampSpeed(2.4)).toBe(2.5);
    expect(clampSpeed(5)).toBe(5);
  });

  it('clampThickness：钳制 1~12px，非法回落默认', () => {
    expect(clampThickness(0)).toBe(DEFAULT_LINE_DECOR_OPT.thickness);
    expect(clampThickness(undefined)).toBe(DEFAULT_LINE_DECOR_OPT.thickness);
    expect(clampThickness(0.4)).toBe(1);
    expect(clampThickness(99)).toBe(12);
    expect(clampThickness(6)).toBe(6);
  });

  it('dashPeriod：随线宽缩放且钳制 12~40', () => {
    expect(dashPeriod(1)).toBe(12);
    expect(dashPeriod(3)).toBe(15);
    expect(dashPeriod(12)).toBe(40);
    expect(dashPeriod(7)).toBe(35);
  });

  it('dashBackground：横向 90deg / 纵向 180deg，包含主副色与周期', () => {
    const h = dashBackground('#4dd0e1', '#e0faff', 20, false);
    expect(h).toContain('repeating-linear-gradient');
    expect(h).toContain('90deg');
    expect(h).toContain('#4dd0e1');
    expect(h).toContain('#e0faff');
    expect(h).toContain('10px'); // 半周期
    expect(h).toContain('20px'); // 全周期
    const v = dashBackground('#4dd0e1', '#e0faff', 20, true);
    expect(v).toContain('180deg');
  });

  it('gradientBackground：静态单程渐变；流动三角波周期可无缝翻滚', () => {
    const s = gradientBackground('#4dd0e1', '#e0faff', 24, false, false);
    expect(s).toBe('linear-gradient(90deg, #4dd0e1, #e0faff)');
    const f = gradientBackground('#4dd0e1', '#e0faff', 24, true, true);
    expect(f).toContain('repeating-linear-gradient(180deg');
    expect(f).toContain('12px'); // 半周期处副色
    expect(f).toContain('24px'); // 全周期处回主色（无缝）
  });

  it('wavePath：横向起于左中、终于右缘；纵向轴互换；段数 = periods*2', () => {
    const h = wavePath(false, 8, 8);
    expect(h.startsWith('M0 12 Q')).toBe(true);
    expect(h.endsWith('240 12')).toBe(true);
    // 首个 Q + 后续 T 反射段
    expect(h.match(/T /g)).toHaveLength(15);
    const v = wavePath(true, 4, 6);
    expect(v.startsWith('M12 0 Q')).toBe(true);
    expect(v.endsWith('12 240')).toBe(true);
    expect(v.match(/T /g)).toHaveLength(7);
  });

  it('normalizeLineDecorOption：空对象回落默认，脏数据安全兜底', () => {
    const d = normalizeLineDecorOption(undefined);
    expect(d).toEqual(DEFAULT_LINE_DECOR_OPT);
    const dirty = normalizeLineDecorOption({
      styleType: 'not-a-style',
      flowDir: 'diagonal',
      color: '',
      speed: 999,
      thickness: -3,
      opacity: 7,
      flow: false,
      glow: false,
    });
    expect(dirty.styleType).toBe('comet');
    expect(dirty.flowDir).toBe('right');
    expect(dirty.color).toBe(DEFAULT_LINE_DECOR_OPT.color);
    expect(dirty.speed).toBe(12);
    expect(dirty.thickness).toBe(DEFAULT_LINE_DECOR_OPT.thickness);
    expect(dirty.flow).toBe(false);
    expect(dirty.glow).toBe(false);
    const custom = normalizeLineDecorOption({ styleType: 'wave', flowDir: 'up', speed: 2.5, thickness: 8 });
    expect(custom.styleType).toBe('wave');
    expect(custom.flowDir).toBe('up');
    expect(custom.speed).toBe(2.5);
    expect(custom.thickness).toBe(8);
    expect(custom.glow).toBe(true);
  });

  it('LINE_DECOR_STYLES：6 款样式 key 唯一', () => {
    expect(LINE_DECOR_STYLES).toHaveLength(6);
    const keys = LINE_DECOR_STYLES.map((s) => s.key);
    expect(new Set(keys).size).toBe(6);
  });
});
