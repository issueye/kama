/** ColorInput 纯函数单测：色值解析、序列化与透明度安全覆盖（M35 优化；M41 弹层取色器 HSV 转换） */
import { describe, expect, it } from 'vitest';
import { formatColor, hsvToRgb, parseColor, rgbToHsv, toRgbaText, withAlpha } from './ColorInput';

describe('parseColor', () => {
  it('支持 3/6 位 hex 与大小写、可带 #', () => {
    expect(parseColor('#ffffff')).toEqual({ r: 255, g: 255, b: 255, alpha: 255, unset: false });
    expect(parseColor('#4DD0E1')).toEqual({ r: 0x4d, g: 0xd0, b: 0xe1, alpha: 255, unset: false });
    expect(parseColor('fff')).toEqual({ r: 255, g: 255, b: 255, alpha: 255, unset: false });
  });

  it('支持 4/8 位带透明度 hex', () => {
    expect(parseColor('#4dd0e180')).toEqual({ r: 0x4d, g: 0xd0, b: 0xe1, alpha: 0x80, unset: false });
    expect(parseColor('#f0f8')).toEqual({ r: 255, g: 0, b: 255, alpha: 136, unset: false });
  });

  it('支持 rgb() 与 rgba() 格式（含浮点与百分比 alpha）', () => {
    expect(parseColor('rgb(255, 128, 0)')).toEqual({ r: 255, g: 128, b: 0, alpha: 255, unset: false });
    expect(parseColor('rgba(77, 208, 225, 0.5)')).toEqual({ r: 77, g: 208, b: 225, alpha: 128, unset: false });
    expect(parseColor('rgba(77, 208, 225, 50%)')).toEqual({ r: 77, g: 208, b: 225, alpha: 128, unset: false });
  });

  it('transparent / 空值 / 非法值 → unset', () => {
    expect(parseColor('transparent').unset).toBe(true);
    expect(parseColor('').unset).toBe(true);
    expect(parseColor(undefined).unset).toBe(true);
    expect(parseColor('not-a-color').unset).toBe(true);
  });
});

describe('formatColor', () => {
  it('不透明输出 6 位 #RRGGBB', () => {
    expect(formatColor({ r: 0x4d, g: 0xd0, b: 0xe1, alpha: 255, unset: false })).toBe('#4dd0e1');
  });

  it('带透明度输出 8 位 #RRGGBBAA，unset 输出 transparent', () => {
    expect(formatColor({ r: 0x4d, g: 0xd0, b: 0xe1, alpha: 0x80, unset: false })).toBe('#4dd0e180');
    expect(formatColor({ r: 0, g: 0, b: 0, alpha: 0, unset: true })).toBe('transparent');
  });

  it('字节钳制到 0-255 并补零', () => {
    expect(formatColor({ r: 300, g: -5, b: 0, alpha: 128, unset: false })).toBe('#ff000080');
  });
});

describe('withAlpha', () => {
  it('向 6 位 hex 赋予透明度后缀', () => {
    expect(withAlpha('#4dd0e1', '80')).toBe('#4dd0e180');
    expect(withAlpha('#ffffff', '66')).toBe('#ffffff66');
  });

  it('向已有 8 位 hex 覆盖透明度后缀，绝不产生 10 位非法 hex', () => {
    expect(withAlpha('#4dd0e180', '66')).toBe('#4dd0e166');
    expect(withAlpha('#0284c7ff', '40')).toBe('#0284c740');
  });

  it('向 rgba/rgb 字符串赋予指定透明度并序列化为 hex', () => {
    expect(withAlpha('rgba(77, 208, 225, 0.2)', '80')).toBe('#4dd0e180');
  });

  it('空值或 transparent 安全回落', () => {
    expect(withAlpha('', '66')).toBe('transparent');
    expect(withAlpha(undefined, '66')).toBe('transparent');
  });
});

describe('rgbToHsv / hsvToRgb（M41 弹层取色器）', () => {
  it('基准色往返：RGB → HSV → RGB 恢复原值', () => {
    for (const [r, g, b] of [
      [0x4d, 0xd0, 0xe1],
      [255, 255, 255],
      [0, 0, 0],
      [255, 0, 0],
      [19, 206, 102],
      [128, 64, 200],
    ] as Array<[number, number, number]>) {
      const hsv = rgbToHsv(r, g, b);
      const back = hsvToRgb(hsv.h, hsv.s, hsv.v);
      expect(back.r).toBe(r);
      expect(back.g).toBe(g);
      expect(back.b).toBe(b);
    }
  });

  it('色相与饱和度/明度语义正确', () => {
    expect(rgbToHsv(255, 0, 0)).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHsv(0, 255, 0)).toEqual({ h: 120, s: 1, v: 1 });
    expect(rgbToHsv(0, 0, 255)).toEqual({ h: 240, s: 1, v: 1 });
    expect(rgbToHsv(0, 0, 0)).toEqual({ h: 0, s: 0, v: 0 });
    expect(rgbToHsv(255, 255, 255)).toEqual({ h: 0, s: 0, v: 1 });
  });

  it('hsvToRgb 钳制非法输入（h 越界取模、s/v 越界钳制）', () => {
    expect(hsvToRgb(360, 1, 1)).toEqual({ r: 255, g: 0, b: 0 });
    expect(hsvToRgb(-120, 1, 1)).toEqual({ r: 0, g: 0, b: 255 });
    expect(hsvToRgb(0, 2, 2)).toEqual({ r: 255, g: 0, b: 0 });
    expect(hsvToRgb(120, 0, 5)).toEqual({ r: 255, g: 255, b: 255 });
    expect(hsvToRgb(90, 1, -3)).toEqual({ r: 0, g: 0, b: 0 });
  });

  it('toRgbaText 输出 rgba(r, g, b, a) 展示格式', () => {
    expect(toRgbaText(19, 206, 102, 204)).toBe('rgba(19, 206, 102, 0.8)');
    expect(toRgbaText(77, 208, 225, 255)).toBe('rgba(77, 208, 225, 1)');
    expect(toRgbaText(0, 0, 0, 0)).toBe('rgba(0, 0, 0, 0)');
  });
});
