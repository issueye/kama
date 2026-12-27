/**
 * 拖拽/缩放指针状态机（DOC-03 §6.2）。
 * 设计取舍：window 级 pointermove/up 监听替代 setPointerCapture（同样防快速拖动丢事件，
 * 且不怕指针越过 iframe/画布边界）；过程走 RAF 节流的 preview，pointerup 一次性 commit。
 * 核心抽为 createDragResizeController（与 React 解耦，可直测），useDragResize 仅做薄适配：
 * begin 引用恒定，Canvas 侧依赖它的回调才能保持稳定、让 WidgetFrame 的 memo 生效。
 */
import { useRef } from 'react';
import { computeSnap, unionRect, applyGroupResize, type GuideLine, type Rect, type ResizeHandle } from './geometry';

export type { ResizeHandle };

export interface DragResizeOptions {
  /** 显示缩放比：屏幕像素 / 逻辑像素 */
  scale: number;
  /** 参与拖拽的起始矩形（选中的组件们；缩放时可能包含编组/多选多个组件） */
  getStartRects: () => Record<string, Rect>;
  /** 未选中组件的矩形（吸附候选） */
  getOthers: () => Rect[];
  snapEnabled: () => boolean;
  onPreview: (rects: Record<string, Rect>, lines: GuideLine[]) => void;
  onCommit: () => void;
}

/**
 * 拖拽状态机核心。
 * 关键约束：起始矩形必须在 begin 时冻结一次。拖拽中每次 setPreview 都会让宿主重渲染，
 * getStartRects 若逐帧重读会把上一帧预览误当起点，绝对位移逐帧复合，组件越拖越快直接飞出画布。
 * scale / 吸附开关 / 吸附候选允许拖拽中途变化，不影响「冻结起点 + 绝对位移」的语义。
 */
export function createDragResizeController() {
  let live: DragResizeOptions | null = null;
  let dragging = false;
  let startRects: Record<string, Rect> = {};
  let rafId = 0;
  let lastEvent: { dx: number; dy: number; alt: boolean; shift: boolean } | null = null;
  const startScreen = { x: 0, y: 0 };

  const applyFrame = (mode: 'move' | ResizeHandle): void => {
    const opts = live;
    const raw = lastEvent;
    if (!opts || !raw) return;
    if (Object.keys(startRects).length === 0) return;

    if (mode === 'move') {
      let dx = raw.dx;
      let dy = raw.dy;
      const moved = Object.fromEntries(
        Object.entries(startRects).map(([id, rect]) => [id, { ...rect, x: rect.x + dx, y: rect.y + dy }]),
      );
      const lines: GuideLine[] = [];
      if (opts.snapEnabled() && !raw.alt) {
        const snap = computeSnap(unionRect(Object.values(moved)), opts.getOthers(), { w: 1e9, h: 1e9 }, 8 / opts.scale);
        dx += snap.dx;
        dy += snap.dy;
        lines.push(...snap.lines);
        for (const [id, rect] of Object.entries(moved)) {
          moved[id] = { ...rect, x: rect.x + snap.dx, y: rect.y + snap.dy };
        }
      }
      opts.onPreview(moved, lines);
      return;
    }

    // 缩放：单组件或多选/编组整组 8 方向等比缩放（按住 Shift 锁定等比）
    opts.onPreview(applyGroupResize(startRects, mode, raw.dx, raw.dy, raw.shift), []);
  };

  const begin = (mode: 'move' | ResizeHandle, e: { clientX: number; clientY: number }): void => {
    if (dragging || !live) return;
    dragging = true;
    // 冻结起点。须在宿主 select 之后调用——Canvas 侧实现读取实时 store，已包含刚选中的组件
    startRects = live.getStartRects();
    startScreen.x = e.clientX;
    startScreen.y = e.clientY;
    lastEvent = null;

    const cleanup = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      dragging = false;
    };

    const onMove = (ev: PointerEvent): void => {
      const opts = live;
      if (!opts) return;
      lastEvent = {
        dx: (ev.clientX - startScreen.x) / opts.scale,
        dy: (ev.clientY - startScreen.y) / opts.scale,
        alt: ev.altKey,
        shift: ev.shiftKey,
      };
      if (!rafId) {
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          applyFrame(mode);
        });
      }
    };
    const onUp = (): void => {
      cleanup();
      if (lastEvent) {
        // 最后一帧落定后再 commit，避免丢掉松手前的最终位置
        applyFrame(mode);
        live?.onCommit();
      }
      lastEvent = null;
    };
    const onCancel = (): void => {
      // pointercancel：回滚到起始矩形并结束
      cleanup();
      lastEvent = null;
      live?.onPreview({ ...startRects }, []);
      live?.onCommit();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  return {
    begin,
    /** 宿主每次渲染后同步最新选项（scale 等实时项随之更新） */
    setOptions(next: DragResizeOptions): void {
      live = next;
    },
  };
}

export type DragResizeController = ReturnType<typeof createDragResizeController>;

export function useDragResize(options: DragResizeOptions) {
  const controllerRef = useRef<DragResizeController | null>(null);
  if (!controllerRef.current) controllerRef.current = createDragResizeController();
  controllerRef.current.setOptions(options);
  return { begin: controllerRef.current.begin };
}
