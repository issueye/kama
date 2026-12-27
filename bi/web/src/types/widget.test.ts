/** toWidget 旧数据迁移单测（M53：私有 option.opacity 并入 style.opacity 单轨） */
import { describe, expect, it } from 'vitest';
import { toWidget, type WidgetJson } from './widget';

const base = (option: WidgetJson['option']): WidgetJson =>
  ({
    id: 7,
    type: 'decoration',
    name: '装饰',
    x: 0,
    y: 0,
    w: 200,
    h: 100,
    z: 1,
    locked: false,
    hidden: false,
    option,
    dataConfig: { kind: 'static', value: { text: '' } },
  }) as WidgetJson;

describe('toWidget opacity 单轨迁移（M53）', () => {
  it('仅有私有 option.opacity → 迁移到 style.opacity 并删除私有键', () => {
    const w = toWidget(base({ opacity: 0.5 }));
    expect(w.option.style?.opacity).toBe(0.5);
    expect((w.option as { opacity?: number }).opacity).toBeUndefined();
  });

  it('双写取乘积（容器 × 内层的历史视觉）', () => {
    const w = toWidget(base({ opacity: 0.5, style: { opacity: 0.8 } }));
    expect(w.option.style?.opacity).toBe(0.4);
    expect((w.option as { opacity?: number }).opacity).toBeUndefined();
  });

  it('无私有键时不改动 style', () => {
    const w = toWidget(base({ style: { opacity: 0.9 } }));
    expect(w.option.style?.opacity).toBe(0.9);
  });

  it('迁移值钳制到 0~1 并保留 3 位小数', () => {
    const w = toWidget(base({ opacity: 0.333333, style: { opacity: 1 } }));
    expect(w.option.style?.opacity).toBe(0.333);
  });

  it('无边框样式的历史数据迁移后生成 style 段', () => {
    const w = toWidget(base({ opacity: 0.3 }));
    expect(w.option.style?.opacity).toBe(0.3);
  });
});

describe('toWidget borderRadius 单轨迁移（M55）', () => {
  it('仅有私有 option.borderRadius → 迁移到 style 并删除私有键', () => {
    const w = toWidget(base({ borderRadius: 12 }));
    expect(w.option.style?.borderRadius).toBe(12);
    expect((w.option as { borderRadius?: number }).borderRadius).toBeUndefined();
  });

  it('双写取 max（外层裁切口径）', () => {
    const w = toWidget(base({ borderRadius: 4, style: { borderRadius: 10 } }));
    expect(w.option.style?.borderRadius).toBe(10);
    expect((w.option as { borderRadius?: number }).borderRadius).toBeUndefined();
  });

  it('无私有键时不改动 style', () => {
    const w = toWidget(base({ style: { borderRadius: 8 } }));
    expect(w.option.style?.borderRadius).toBe(8);
  });
});

describe('toWidget divider → line-decor 装饰族合并（M57）', () => {
  const divider = (option: Record<string, unknown>): WidgetJson =>
    ({
      id: 9,
      type: 'divider',
      name: '横线',
      x: 0,
      y: 0,
      w: 320,
      h: 20,
      z: 1,
      locked: false,
      hidden: false,
      option,
      dataConfig: { kind: 'static', value: { text: '' } },
    }) as WidgetJson;

  it('类型改为 line-decor，实线映射 gradient 且关 flow', () => {
    const w = toWidget(divider({ direction: 'horizontal', lineStyle: 'solid', color: '#ff0000', thickness: 4 }));
    expect(w.type).toBe('line-decor');
    expect(w.option.styleType).toBe('gradient');
    expect(w.option.flow).toBe(false);
    expect(w.option.flowDir).toBe('right');
    expect(w.option.thickness).toBe(4);
    expect(w.option.color).toBe('#ff0000');
  });

  it('虚线映射 dashed；纵向映射 flowDir up', () => {
    const w = toWidget(divider({ direction: 'vertical', lineStyle: 'dashed', thickness: 6 }));
    expect(w.option.styleType).toBe('dashed');
    expect(w.option.flowDir).toBe('up');
  });

  it('原 option 的 title/style 段保留，divider 键删除', () => {
    const w = toWidget(divider({ direction: 'horizontal', thickness: 2, title: { show: false }, style: { opacity: 0.5 } }));
    expect(w.option.title).toEqual({ show: false });
    expect(w.option.style?.opacity).toBe(0.5);
    expect((w.option as { direction?: string }).direction).toBeUndefined();
    expect((w.option as { lineStyle?: string }).lineStyle).toBeUndefined();
  });
});
