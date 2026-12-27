import { describe, expect, it } from 'vitest';
import { compositeToRuntime, normalizeCompositeWidgets } from './composite';
import type { WidgetJson } from './widget';

describe('normalizeCompositeWidgets', () => {
  it('minX/minY 置零并重排 z', () => {
    const { widgets, width, height } = normalizeCompositeWidgets([
      { x: 40, y: 100, w: 280, h: 120, z: 5 },
      { x: 340, y: 100, w: 280, h: 120, z: 2 },
    ]);
    expect(widgets[0]).toMatchObject({ x: 0, y: 0, z: 1 });
    expect(widgets[1]).toMatchObject({ x: 300, y: 0, z: 2 });
    expect(width).toBe(580);
    expect(height).toBe(120);
  });

  it('空数组返回零包围盒', () => {
    expect(normalizeCompositeWidgets([])).toEqual({ widgets: [], width: 0, height: 0 });
  });
});

describe('compositeToRuntime', () => {
  const src: WidgetJson[] = [
    {
      type: 'stat',
      name: 'A',
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      z: 1,
      locked: false,
      hidden: false,
      option: {},
      dataConfig: { kind: 'static', value: {} },
    } as WidgetJson,
  ];

  it('落点偏移叠加相对坐标', () => {
    const out = compositeToRuntime(src, { x: 200, y: 300 });
    expect(out[0]?.x).toBe(200);
    expect(out[0]?.y).toBe(300);
    expect(out[0]?.id).toMatch(/^w-/);
  });

  it('同组多组件重分配新组 id', () => {
    const grouped = [
      { ...src[0], option: { groupId: 'g-old' } },
      { ...src[0], name: 'B', x: 120, option: { groupId: 'g-old' } },
    ] as WidgetJson[];
    const out = compositeToRuntime(grouped, { x: 0, y: 0 });
    const gid = (out[0]?.option as { groupId?: string }).groupId;
    expect(gid).toBeTruthy();
    expect(gid).not.toBe('g-old');
    expect((out[1]?.option as { groupId?: string }).groupId).toBe(gid);
  });

  it('单组件组 id 被清空', () => {
    const single = [{ ...src[0], option: { groupId: 'g-old' } }] as WidgetJson[];
    const out = compositeToRuntime(single, { x: 0, y: 0 });
    expect((out[0]?.option as { groupId?: string }).groupId).toBeUndefined();
  });
});
