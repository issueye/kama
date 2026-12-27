/**
 * createDragResizeController 单测。核心回归：「起始矩形必须在 begin 时冻结」——
 * 曾经的缺陷是逐帧重读 getStartRects，把上一帧预览误当起点，
 * 绝对位移 dx 逐帧复合，组件越拖越快直接飞出画布。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDragResizeController, type DragResizeOptions } from './useDragResize';
import type { GuideLine, Rect } from './geometry';

type Handler = (ev: { clientX: number; clientY: number; altKey: boolean; shiftKey: boolean }) => void;

/** node 环境无 window：装一个最小假 window，可手动派发指针事件与 flush RAF */
function installFakeWindow() {
  const listeners = new Map<string, Set<Handler>>();
  const rafCallbacks = new Map<number, () => void>();
  let rafSeq = 0;
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: Handler): void => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Handler): void => {
      listeners.get(type)?.delete(fn);
    },
    requestAnimationFrame: (cb: () => void): number => {
      rafSeq += 1;
      rafCallbacks.set(rafSeq, cb);
      return rafSeq;
    },
    cancelAnimationFrame: (id: number): void => {
      rafCallbacks.delete(id);
    },
  });
  return {
    fire(type: string, x: number, y: number, alt = false, shift = false): void {
      for (const fn of [...(listeners.get(type) ?? [])]) fn({ clientX: x, clientY: y, altKey: alt, shiftKey: shift });
    },
    flushRaf(): void {
      const pending = [...rafCallbacks.values()];
      rafCallbacks.clear();
      for (const cb of pending) cb();
    },
    listenerCount(type: string): number {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

/** 模拟 Canvas 侧接线：getStartRects 返回预览值（若存在），onPreview 写回预览——与真实数据流一致 */
function makeHarness(committed: Record<string, Rect>) {
  const store = {
    committed: { ...committed },
    preview: null as Record<string, Rect> | null,
    commits: 0,
  };
  const options: DragResizeOptions = {
    scale: 1,
    getStartRects: () => {
      const out: Record<string, Rect> = {};
      for (const [id, rect] of Object.entries(store.committed)) {
        out[id] = store.preview?.[id] ?? rect;
      }
      return out;
    },
    getOthers: () => [],
    snapEnabled: () => false,
    onPreview: (rects: Record<string, Rect>, _lines: GuideLine[]) => {
      store.preview = rects;
    },
    onCommit: () => {
      store.commits += 1;
    },
  };
  return { store, options };
}

describe('createDragResizeController · 拖拽起点冻结', () => {
  let w: ReturnType<typeof installFakeWindow>;

  beforeEach(() => {
    w = installFakeWindow();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('连续 pointermove 预览按「起点 + 绝对位移」计算，不逐帧复合', () => {
    const { store, options } = makeHarness({ a: { x: 100, y: 100, w: 50, h: 40 } });
    const ctrl = createDragResizeController();
    ctrl.setOptions(options);
    ctrl.begin('move', { clientX: 0, clientY: 0 });

    w.fire('pointermove', 10, 5);
    w.flushRaf();
    expect(store.preview?.a).toEqual({ x: 110, y: 105, w: 50, h: 40 });

    // 第二帧：dx=15 是相对拖拽起点的绝对位移，结果应为 100+15，而非 110+15（复合）
    w.fire('pointermove', 15, 8);
    w.flushRaf();
    expect(store.preview?.a).toEqual({ x: 115, y: 108, w: 50, h: 40 });
  });

  it('begin 后中途变更 getStartRects 返回值不影响本次拖拽（冻结语义）', () => {
    const { store, options } = makeHarness({ a: { x: 0, y: 0, w: 50, h: 50 } });
    const ctrl = createDragResizeController();
    ctrl.setOptions(options);
    ctrl.begin('move', { clientX: 0, clientY: 0 });
    store.committed.a = { x: 999, y: 999, w: 50, h: 50 };

    w.fire('pointermove', 30, 0);
    w.flushRaf();
    expect(store.preview?.a?.x).toBe(30);
  });

  it('pointerup 先落定最后一帧再 commit，并移除监听', () => {
    const { store, options } = makeHarness({ a: { x: 0, y: 0, w: 50, h: 50 } });
    const ctrl = createDragResizeController();
    ctrl.setOptions(options);
    ctrl.begin('move', { clientX: 0, clientY: 0 });

    w.fire('pointermove', 42, 0);
    w.fire('pointerup', 42, 0);
    expect(store.preview?.a?.x).toBe(42);
    expect(store.commits).toBe(1);
    expect(w.listenerCount('pointermove')).toBe(0);
    expect(w.listenerCount('pointerup')).toBe(0);

    // 松手后再 move 不再产生预览
    w.fire('pointermove', 100, 100);
    w.flushRaf();
    expect(store.preview?.a?.x).toBe(42);
  });

  it('dragging 期间重复 begin 被忽略', () => {
    const { options } = makeHarness({ a: { x: 0, y: 0, w: 50, h: 50 } });
    const ctrl = createDragResizeController();
    ctrl.setOptions(options);
    ctrl.begin('move', { clientX: 0, clientY: 0 });
    ctrl.begin('move', { clientX: 100, clientY: 100 });
    expect(w.listenerCount('pointermove')).toBe(1);
  });

  it('pointercancel 回滚到起始矩形并 commit', () => {
    const { store, options } = makeHarness({ a: { x: 7, y: 9, w: 50, h: 50 } });
    const ctrl = createDragResizeController();
    ctrl.setOptions(options);
    ctrl.begin('move', { clientX: 0, clientY: 0 });
    w.fire('pointermove', 120, 80);
    w.flushRaf();
    expect(store.preview?.a?.x).toBe(127);

    w.fire('pointercancel', 120, 80);
    expect(store.preview?.a).toEqual({ x: 7, y: 9, w: 50, h: 50 });
    expect(store.commits).toBe(1);
  });

  it('缩放模式同样基于冻结起点，宽高不复合', () => {
    const { store, options } = makeHarness({ a: { x: 0, y: 0, w: 100, h: 100 } });
    const ctrl = createDragResizeController();
    ctrl.setOptions(options);
    ctrl.begin('se', { clientX: 0, clientY: 0 });

    w.fire('pointermove', 20, 10);
    w.flushRaf();
    expect(store.preview?.a).toEqual({ x: 0, y: 0, w: 120, h: 110 });

    w.fire('pointermove', 30, 15);
    w.flushRaf();
    expect(store.preview?.a).toEqual({ x: 0, y: 0, w: 130, h: 115 });
  });

  it('按住 Shift 缩放单组件时锁定起始宽高比', () => {
    const { store, options } = makeHarness({ a: { x: 0, y: 0, w: 200, h: 100 } }); // 2:1 宽高比
    const ctrl = createDragResizeController();
    ctrl.setOptions(options);
    ctrl.begin('se', { clientX: 0, clientY: 0 });

    // 拖拽 dx=50, dy=10，按住 Shift (shiftKey=true)
    w.fire('pointermove', 50, 10, false, true);
    w.flushRaf();
    // 比例 2:1，scale = 1.25 -> 250 x 125
    expect(store.preview?.a).toEqual({ x: 0, y: 0, w: 250, h: 125 });
  });
});
