/** geometry 纯函数单测（DOC-03 §11：坐标换算/命中/吸附/对齐分布/clamp） */
import { describe, expect, it } from 'vitest';
import {
  alignTo,
  applyMove,
  applyResize,
  clampRect,
  computeSnap,
  distribute,
  hitTest,
  marqueeSelect,
  normalizeRect,
  rectContains,
  rectsIntersect,
  roundToGrid,
  toLogical,
  unionRect,
  applyGroupResize,
  type Rect,
} from './geometry';

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

describe('toLogical 坐标换算（scale≠1）', () => {
  it('scale=1 时为恒等', () => {
    expect(toLogical({ x: 120, y: 80 }, { x: 0, y: 0 }, 1)).toEqual({ x: 120, y: 80 });
  });
  it('scale=0.5 时屏幕坐标除以 scale', () => {
    expect(toLogical({ x: 120, y: 80 }, { x: 0, y: 0 }, 0.5)).toEqual({ x: 240, y: 160 });
  });
  it('画布有偏移时先减原点再除', () => {
    expect(toLogical({ x: 160, y: 140 }, { x: 40, y: 20 }, 0.5)).toEqual({ x: 240, y: 240 });
  });
});

describe('move / clamp / resize', () => {
  it('applyMove 平移不改尺寸', () => {
    expect(applyMove(rect(10, 10, 50, 40), 5, -3)).toEqual(rect(15, 7, 50, 40));
  });
  it('clampRect 越界拉回、最小尺寸兜底', () => {
    expect(clampRect(rect(-10, -10, 50, 40), 800, 600)).toEqual(rect(0, 0, 50, 40));
    expect(clampRect(rect(790, 590, 50, 40), 800, 600)).toEqual(rect(750, 560, 50, 40));
    expect(clampRect(rect(0, 0, 5, 5), 800, 600).w).toBe(20);
  });
  it('applyResize 东/南手柄只改宽高', () => {
    expect(applyResize(rect(10, 10, 50, 40), 'e', 20, 100)).toEqual(rect(10, 10, 70, 40));
    expect(applyResize(rect(10, 10, 50, 40), 's', 100, -10)).toEqual(rect(10, 10, 50, 30));
  });
  it('applyResize 西/北手柄动起点并保持宽高为正', () => {
    expect(applyResize(rect(50, 50, 50, 40), 'w', 10, 0)).toEqual(rect(60, 50, 40, 40));
    expect(applyResize(rect(50, 50, 50, 40), 'n', 0, 15)).toEqual(rect(50, 65, 50, 25));
  });
  it('normalizeRect 翻转负宽高', () => {
    expect(normalizeRect(rect(60, 60, -30, -20))).toEqual(rect(30, 40, 30, 20));
  });
});

describe('hit / intersect / union', () => {
  it('rectContains 边界命中', () => {
    expect(rectContains(rect(0, 0, 10, 10), { x: 10, y: 5 })).toBe(true);
    expect(rectContains(rect(0, 0, 10, 10), { x: 10.1, y: 5 })).toBe(false);
  });
  it('rectsIntersect 分离与相交', () => {
    expect(rectsIntersect(rect(0, 0, 10, 10), rect(20, 20, 5, 5))).toBe(false);
    expect(rectsIntersect(rect(0, 0, 10, 10), rect(9, 9, 5, 5))).toBe(true);
  });
  it('unionRect 求包围盒', () => {
    expect(unionRect([rect(10, 10, 10, 10), rect(30, 40, 10, 10)])).toEqual(rect(10, 10, 30, 40));
  });
  it('hitTest 返回 z 最高的命中组件，hidden 不参与', () => {
    const widgets = [
      { id: 'a', z: 1, x: 0, y: 0, w: 100, h: 100 },
      { id: 'b', z: 2, x: 50, y: 50, w: 100, h: 100 },
      { id: 'c', z: 3, x: 60, y: 60, w: 20, h: 20, hidden: true },
    ];
    expect(hitTest(widgets, { x: 70, y: 70 })).toBe('b');
    expect(hitTest(widgets, { x: 10, y: 10 })).toBe('a');
    expect(hitTest(widgets, { x: 500, y: 500 })).toBeNull();
  });
  it('marqueeSelect 返回相交组件 id', () => {
    const widgets = [
      { id: 'a', x: 0, y: 0, w: 50, h: 50 },
      { id: 'b', x: 100, y: 100, w: 50, h: 50, hidden: true },
      { id: 'c', x: 200, y: 0, w: 50, h: 50 },
    ];
    expect(marqueeSelect(widgets, rect(40, 40, 200, 20))).toEqual(['a', 'c']);
  });
});

describe('computeSnap 吸附', () => {
  const canvas = { w: 1920, h: 1080 };
  it('接近画布左边时吸附并给出参考线', () => {
    const result = computeSnap(rect(6, 100, 100, 50), [], canvas, 8);
    expect(result.dx).toBe(-6);
    expect(result.lines).toContainEqual({ axis: 'v', pos: 0 });
    expect(result.dy).toBe(0);
  });
  it('接近其他组件左边时吸附到对方右边', () => {
    const result = computeSnap(rect(196, 0, 100, 50), [rect(100, 0, 100, 50)], canvas, 8);
    expect(result.dx).toBe(4);
    expect(result.lines).toContainEqual({ axis: 'v', pos: 200 });
  });
  it('超出阈值不吸附', () => {
    const result = computeSnap(rect(180, 50, 100, 50), [rect(100, 200, 100, 50)], canvas, 8);
    expect(result.dx).toBe(0);
    expect(result.dy).toBe(0);
    expect(result.lines).toEqual([]);
  });
});

describe('align / distribute / grid', () => {
  const bounds = rect(0, 0, 300, 200);
  const a = rect(10, 20, 40, 30);
  const b = rect(50, 60, 60, 40);

  it('alignTo left / right / hcenter', () => {
    expect(alignTo([a, b], 'left', bounds)).toEqual([rect(0, 20, 40, 30), rect(0, 60, 60, 40)]);
    expect(alignTo([a, b], 'right', bounds)).toEqual([rect(260, 20, 40, 30), rect(240, 60, 60, 40)]);
    expect(alignTo([a, b], 'hcenter', bounds)).toEqual([rect(130, 20, 40, 30), rect(120, 60, 60, 40)]);
  });

  it('alignTo top / bottom / vcenter', () => {
    expect(alignTo([a, b], 'top', bounds)).toEqual([rect(10, 0, 40, 30), rect(50, 0, 60, 40)]);
    expect(alignTo([a, b], 'bottom', bounds)).toEqual([rect(10, 170, 40, 30), rect(50, 160, 60, 40)]);
    expect(alignTo([a, b], 'vcenter', bounds)).toEqual([rect(10, 85, 40, 30), rect(50, 80, 60, 40)]);
  });

  it('distribute 水平等分间距', () => {
    const r1 = rect(0, 0, 50, 50);
    const r2 = rect(40, 0, 50, 50);
    const r3 = rect(300, 0, 50, 50);
    const result = distribute([r1, r2, r3], 'h');
    expect(result[0]?.x).toBe(0);
    expect(result[1]?.x).toBe(150);
    expect(result[2]?.x).toBe(300);
  });

  it('distribute 少于 3 个原样返回', () => {
    const rects = [rect(0, 0, 50, 50), rect(300, 0, 50, 50)];
    expect(distribute(rects, 'v')).toEqual(rects);
  });

  it('roundToGrid 接近网格步进取整', () => {
    expect(roundToGrid(14, 10)).toBe(10);
    expect(roundToGrid(16, 10)).toBe(20);
  });
});

describe('applyGroupResize 编组与多选整组等比缩放', () => {
  it('单组件时等价于单矩形缩放', () => {
    const start = { a: rect(100, 100, 200, 100) };
    const res = applyGroupResize(start, 'se', 50, 20);
    expect(res.a).toEqual(rect(100, 100, 250, 120));
  });

  it('多组件编组拖拽右下角 (se) 等比扩大', () => {
    const start = {
      a: rect(100, 100, 100, 100),
      b: rect(200, 100, 100, 100),
    };
    const res = applyGroupResize(start, 'se', 200, 100);
    expect(res.a).toEqual(rect(100, 100, 200, 200));
    expect(res.b).toEqual(rect(300, 100, 200, 200));
  });

  it('多组件编组拖拽左上角 (nw) 改变起点并等比缩放', () => {
    const start = {
      a: rect(100, 100, 100, 100),
      b: rect(200, 100, 100, 100),
    };
    const res = applyGroupResize(start, 'nw', -100, -50);
    expect(res.a).toEqual(rect(0, 50, 150, 150));
    expect(res.b).toEqual(rect(150, 50, 150, 150));
  });

  it('缩小时保证每个组件最小尺寸 MIN_SIZE (20px)', () => {
    const start = {
      a: rect(100, 100, 100, 100),
      b: rect(200, 100, 100, 100),
    };
    const res = applyGroupResize(start, 'se', -180, -90);
    expect(res.a!.w).toBeGreaterThanOrEqual(20);
    expect(res.a!.h).toBeGreaterThanOrEqual(20);
    expect(res.b!.w).toBeGreaterThanOrEqual(20);
    expect(res.b!.h).toBeGreaterThanOrEqual(20);
  });

  it('lockAspect=true 时单组件保持起始宽高比', () => {
    const start = { a: rect(100, 100, 200, 100) }; // 2:1 宽高比
    const res = applyGroupResize(start, 'se', 100, 20, true);
    // scale = Math.max(300/200, 120/100) = 1.5 -> w: 300, h: 150 (保持 2:1)
    expect(res.a).toEqual(rect(100, 100, 300, 150));
  });

  it('lockAspect=true 时左上角 (nw) 缩放保持宽高比并正确偏移原点', () => {
    const start = { a: rect(100, 100, 200, 100) }; // 2:1 宽高比
    const res = applyGroupResize(start, 'nw', -100, -20, true);
    // scale = Math.max(300/200, 120/100) = 1.5 -> w: 300, h: 150 -> x: 100+200-300 = 0, y: 100+100-150 = 50
    expect(res.a).toEqual(rect(0, 50, 300, 150));
  });
});

describe('pan 视口平移与 toLogical 往返一致性', () => {
  it('pan 偏移叠加到 origin 后 toLogical 准确换算', () => {
    const viewport = { w: 1000, h: 800 };
    const screen = { w: 1920, h: 1080 };
    const scale = 0.5;
    const pan = { x: 150, y: -80 };
    const origin = {
      x: (viewport.w - screen.w * scale) / 2 + pan.x,
      y: (viewport.h - screen.h * scale) / 2 + pan.y,
    };

    const logicalPoint = { x: 400, y: 300 };
    // 逻辑坐标转屏幕坐标
    const screenPoint = {
      x: origin.x + logicalPoint.x * scale,
      y: origin.y + logicalPoint.y * scale,
    };

    // 屏幕坐标反解回逻辑坐标
    const restored = toLogical(screenPoint, origin, scale);
    expect(restored).toEqual(logicalPoint);
  });
});
