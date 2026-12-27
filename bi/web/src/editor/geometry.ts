/**
 * 设计器几何内核（DOC-03 §6.1/§6.3）——唯一实现处，全部纯函数、零依赖，是单测的首要目标。
 *
 * 坐标铁律：组件的 x/y/w/h 一律是「设计分辨率下的逻辑像素」；屏幕坐标 = (逻辑坐标 - 画布原点) × displayScale。
 * 任何 pointer 事件计算必须先除以 scale 回逻辑坐标，任何地方不得混用两套坐标。
 */
import type { Rect } from '@/types/widget';

/** 供本目录与调用方统一从 geometry 取矩形类型 */
export type { Rect };

export interface Point {
  x: number;
  y: number;
}

/** 吸附参考线：渲染为画布上的 1px 线（v=竖线取 x，h=横线取 y） */
export interface GuideLine {
  axis: 'v' | 'h';
  pos: number;
}

/** computeSnap 的结果：偏移量 + 应显示的参考线 */
export interface SnapResult {
  dx: number;
  dy: number;
  lines: GuideLine[];
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
export type DistributeAxis = 'h' | 'v';

/** 组件最小尺寸（DOC-04 §5.1 w/h ≥ 20） */
export const MIN_SIZE = 20;

/** 屏幕/设备坐标 → 画布逻辑坐标（DOC-03 §6.1 公式的唯一实现） */
export function toLogical(screenPoint: Point, canvasOrigin: Point, scale: number): Point {
  return {
    x: (screenPoint.x - canvasOrigin.x) / scale,
    y: (screenPoint.y - canvasOrigin.y) / scale,
  };
}

/** 平移矩形（不做任何约束，约束见 clampRect） */
export function applyMove(rect: Rect, dx: number, dy: number): Rect {
  return { ...rect, x: rect.x + dx, y: rect.y + dy };
}

/**
 * 把矩形约束在画布内：尺寸夹到 [MIN_SIZE, 画布]，位置不得越出画布边界。
 * 缩放画布变小时调用方可据此把越界组件拉回来。
 */
export function clampRect(rect: Rect, canvasW: number, canvasH: number): Rect {
  const w = Math.min(Math.max(rect.w, MIN_SIZE), canvasW);
  const h = Math.min(Math.max(rect.h, MIN_SIZE), canvasH);
  return {
    x: Math.min(Math.max(rect.x, 0), canvasW - w),
    y: Math.min(Math.max(rect.y, 0), canvasH - h),
    w,
    h,
  };
}

/** 按 8 方向手柄缩放：handle 为方位缩写（n/s/e/w/ne/nw/se/sw），anchor 是固定不动的对角 */
export function applyResize(
  origin: Rect,
  handle: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw',
  dx: number,
  dy: number,
): Rect {
  let { x, y, w, h } = origin;
  if (handle.includes('e')) w = origin.w + dx;
  if (handle.includes('s')) h = origin.h + dy;
  if (handle.includes('w')) {
    w = origin.w - dx;
    x = origin.x + dx;
  }
  if (handle.includes('n')) {
    h = origin.h - dy;
    y = origin.y + dy;
  }
  // 拖过对边时翻转：宽高保持正值，位置落在拖拽点
  if (w < MIN_SIZE / 2 && (handle.includes('w') || handle.includes('e'))) {
    if (handle.includes('w')) {
      x = origin.x + origin.w;
      w = Math.abs(Math.max(w, -origin.w));
    }
  }
  return normalizeRect({ x, y, w, h });
}

/** 负宽高归一化为正值（向左/上拖过起点时交换锚点） */
export function normalizeRect(rect: Rect): Rect {
  return {
    x: rect.w < 0 ? rect.x + rect.w : rect.x,
    y: rect.h < 0 ? rect.y + rect.h : rect.y,
    w: Math.abs(rect.w),
    h: Math.abs(rect.h),
  };
}

/** 点是否落在矩形内（含边界） */
export function rectContains(rect: Rect, point: Point): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}

/** 两矩形是否相交（框选命中判定） */
export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * 点命中检测：返回最上层的组件 id（z 大者优先，z 相同时数组靠后者优先）。
 * hidden 组件不参与命中；锁定组件可以被选中但由调用方决定是否可拖。
 */
export function hitTest<T extends Rect & { id: string; z: number; hidden?: boolean }>(
  widgets: T[],
  point: Point,
): string | null {
  let best: T | null = null;
  for (const widget of widgets) {
    if (widget.hidden) continue;
    if (!rectContains(widget, point)) continue;
    if (!best || widget.z >= best.z) best = widget;
  }
  return best?.id ?? null;
}

/** 框选：返回与选区相交的组件 id 集合（hidden 不参与） */
export function marqueeSelect<T extends Rect & { id: string; hidden?: boolean }>(
  widgets: T[],
  marquee: Rect,
): string[] {
  return widgets.filter((widget) => !widget.hidden && rectsIntersect(widget, marquee)).map((widget) => widget.id);
}

/** 多个矩形的包围盒 */
export function unionRect(rects: Rect[]): Rect {
  if (rects.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * 吸附计算（DOC-03 §6.3）。
 * 候选线：画布 0 / 中线 / 右(下)边，加上其他矩形的左右(上下)与中线；
 * 移动矩形的三条线各自就近比较，水平垂直独立计算，允许同时命中。
 * threshold 为逻辑像素（调用方传 8 / displayScale 换算）。
 */
export function computeSnap(
  moving: Rect,
  others: Rect[],
  canvas: { w: number; h: number },
  threshold: number,
): SnapResult {
  const verticals: number[] = [0, canvas.w / 2, canvas.w];
  const horizontals: number[] = [0, canvas.h / 2, canvas.h];
  for (const rect of others) {
    verticals.push(rect.x, rect.x + rect.w / 2, rect.x + rect.w);
    horizontals.push(rect.y, rect.y + rect.h / 2, rect.y + rect.h);
  }

  const snapAxis = (edges: number[], candidates: number[]): { delta: number; line: number } | null => {
    let best: { delta: number; line: number } | null = null;
    for (const edge of edges) {
      for (const candidate of candidates) {
        const delta = candidate - edge;
        if (Math.abs(delta) > threshold) continue;
        if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, line: candidate };
      }
    }
    return best;
  };

  const vx = snapAxis([moving.x, moving.x + moving.w / 2, moving.x + moving.w], verticals);
  const hy = snapAxis([moving.y, moving.y + moving.h / 2, moving.y + moving.h], horizontals);

  const lines: GuideLine[] = [];
  if (vx) lines.push({ axis: 'v', pos: vx.line });
  if (hy) lines.push({ axis: 'h', pos: hy.line });

  return { dx: vx?.delta ?? 0, dy: hy?.delta ?? 0, lines };
}

/**
 * 对齐（DOC-03 §6.3 的 6 种）：在 bounds 范围内对齐。
 * 多选时 bounds 传选区包围盒；单选对齐画布时 bounds 传画布矩形。
 * 返回平移后的矩形数组，与入参顺序一一对应。
 */
export function alignTo(rects: Rect[], mode: AlignMode, bounds: Rect): Rect[] {
  if (rects.length === 0) return [];
  return rects.map((rect) => {
    switch (mode) {
      case 'left':
        return { ...rect, x: bounds.x };
      case 'right':
        return { ...rect, x: bounds.x + bounds.w - rect.w };
      case 'hcenter':
        return { ...rect, x: bounds.x + (bounds.w - rect.w) / 2 };
      case 'top':
        return { ...rect, y: bounds.y };
      case 'bottom':
        return { ...rect, y: bounds.y + bounds.h - rect.h };
      case 'vcenter':
        return { ...rect, y: bounds.y + (bounds.h - rect.h) / 2 };
    }
  });
}

/**
 * 分布（2 种）：按轴排序后，让相邻间距相等，首尾固定不动。
 * 少于 3 个矩形没有分布意义，原样返回。
 */
export function distribute(rects: Rect[], axis: DistributeAxis): Rect[] {
  if (rects.length < 3) return [...rects];
  const isH = axis === 'h';
  const startOf = (r: Rect) => (isH ? r.x : r.y);
  const sizeOf = (r: Rect) => (isH ? r.w : r.h);

  const sorted = [...rects].sort((a, b) => startOf(a) - startOf(b));
  const first = sorted[0] as Rect;
  const last = sorted[sorted.length - 1] as Rect;
  const totalSpan = startOf(last) + sizeOf(last) - startOf(first);
  const totalSize = sorted.reduce((sum, r) => sum + sizeOf(r), 0);
  const gap = (totalSpan - totalSize) / (sorted.length - 1);

  const moved = new Map<Rect, number>();
  let cursor = startOf(first);
  for (const rect of sorted) {
    moved.set(rect, cursor);
    cursor += sizeOf(rect) + gap;
  }
  // 用对象身份映射回原数组顺序，保证调用方可以按位替换
  return rects.map((rect) => {
    const pos = moved.get(rect);
    if (pos === undefined) return rect;
    return isH ? { ...rect, x: pos } : { ...rect, y: pos };
  });
}

/** 按网格取整（DOC-03 §6.3：网格开启且未命中吸附时按 10px 取整） */
export function roundToGrid(value: number, grid: number): number {
  return Math.round(value / grid) * grid;
}

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * 8 方向单矩形缩放：负宽高翻转为正，最小尺寸保底 MIN_SIZE (20px)；
 * 当 lockAspect 为 true 时按起始宽高比等比缩放。
 */
export function applyResizeRect(origin: Rect, handle: ResizeHandle, dx: number, dy: number, lockAspect?: boolean): Rect {
  if (lockAspect && origin.w > 0 && origin.h > 0) {
    let scale = 1;
    let newX = origin.x;
    let newY = origin.y;

    if (handle === 'se') {
      scale = Math.max((origin.w + dx) / origin.w, (origin.h + dy) / origin.h);
    } else if (handle === 'sw') {
      scale = Math.max((origin.w - dx) / origin.w, (origin.h + dy) / origin.h);
    } else if (handle === 'ne') {
      scale = Math.max((origin.w + dx) / origin.w, (origin.h - dy) / origin.h);
    } else if (handle === 'nw') {
      scale = Math.max((origin.w - dx) / origin.w, (origin.h - dy) / origin.h);
    } else if (handle === 'e') {
      scale = (origin.w + dx) / origin.w;
    } else if (handle === 'w') {
      scale = (origin.w - dx) / origin.w;
    } else if (handle === 's') {
      scale = (origin.h + dy) / origin.h;
    } else if (handle === 'n') {
      scale = (origin.h - dy) / origin.h;
    }

    const minScale = Math.max(MIN_SIZE / origin.w, MIN_SIZE / origin.h);
    scale = Math.max(scale, minScale);

    const newW = Math.round(origin.w * scale);
    const newH = Math.round(origin.h * scale);

    if (handle.includes('w')) newX = origin.x + origin.w - newW;
    else if (handle === 's' || handle === 'n') newX = Math.round(origin.x + (origin.w - newW) / 2);

    if (handle.includes('n')) newY = origin.y + origin.h - newH;
    else if (handle === 'e' || handle === 'w') newY = Math.round(origin.y + (origin.h - newH) / 2);

    return {
      x: newX,
      y: newY,
      w: Math.max(newW, MIN_SIZE),
      h: Math.max(newH, MIN_SIZE),
    };
  }

  let { x, y, w, h } = origin;
  if (handle.includes('e')) w = origin.w + dx;
  if (handle.includes('s')) h = origin.h + dy;
  if (handle.includes('w')) {
    w = origin.w - dx;
    x = origin.x + dx;
  }
  if (handle.includes('n')) {
    h = origin.h - dy;
    y = origin.y + dy;
  }
  if (w < 0) {
    x += w;
    w = -w;
  }
  if (h < 0) {
    y += h;
    h = -h;
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.max(Math.round(w), MIN_SIZE),
    h: Math.max(Math.round(h), MIN_SIZE),
  };
}

/**
 * 多选/编组整组 8 方向等比联动缩放：
 * 1. 计算所有起始矩形的联合包围盒 U0 = unionRect(Object.values(startRects))；
 * 2. 计算目标包围盒 U1 = applyResizeRect(U0, handle, dx, dy, lockAspect)；
 * 3. 将每个子矩形按照相对 U0 的仿射比例映射到 U1，并保证每个子组件 >= MIN_SIZE；
 * 4. 单矩形时数学等价于 applyResizeRect。
 */
export function applyGroupResize(
  startRects: Record<string, Rect>,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  lockAspect?: boolean,
): Record<string, Rect> {
  const entries = Object.entries(startRects);
  if (entries.length === 0) return {};
  if (entries.length === 1) {
    const [id, rect] = entries[0]!;
    return { [id]: applyResizeRect(rect, handle, dx, dy, lockAspect) };
  }

  const u0 = unionRect(entries.map(([, r]) => r));
  const u1 = applyResizeRect(u0, handle, dx, dy, lockAspect);

  const scaleX = u0.w > 0 ? u1.w / u0.w : 1;
  const scaleY = u0.h > 0 ? u1.h / u0.h : 1;

  const result: Record<string, Rect> = {};
  for (const [id, r] of entries) {
    const relX = r.x - u0.x;
    const relY = r.y - u0.y;

    const newX = Math.round(u1.x + relX * scaleX);
    const newY = Math.round(u1.y + relY * scaleY);
    const newW = Math.max(MIN_SIZE, Math.round(r.w * scaleX));
    const newH = Math.max(MIN_SIZE, Math.round(r.h * scaleY));

    result[id] = { x: newX, y: newY, w: newW, h: newH };
  }
  return result;
}

