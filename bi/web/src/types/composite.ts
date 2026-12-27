/**
 * 组合组件契约类型 —— 对齐 DOC-04 §3.14。
 * 组合 = 可复用的多组件片段：相对坐标组件数组（包围盒左上为原点）。
 */
import type { PageQuery, Rfc3339 } from './common';
import type { Widget, WidgetJson, WidgetType } from './widget';
import { tempId } from '@/utils/id';

/** 组合列表项：不含 widgets，额外含 widgetCount 与包围盒尺寸 */
export interface CompositeListItem {
  id: number;
  name: string;
  category: string;
  width: number;
  height: number;
  thumb: string;
  remark: string;
  widgetCount: number;
  creatorId: number;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** 组合详情：列表项 + 相对坐标组件 */
export interface CompositeDetail extends Omit<CompositeListItem, 'widgetCount'> {
  widgetCount: number;
  widgets: WidgetJson[];
}

/** 组合列表查询参数 */
export interface CompositeListReq extends PageQuery {
  keyword?: string;
  category?: string;
}

/** 新建 / 修改组合请求体（widgets 缺省由调用方归一化） */
export interface CompositeSaveReq {
  name: string;
  category: string;
  thumb: string;
  remark: string;
  /** 修改时省略即不替换组件；新建/另存时必填 */
  widgets?: WidgetJson[];
}

/**
 * 相对坐标归一化（与后端 normalizeCompositeWidgets 同语义，前端落点前复用）：
 * minX/minY 置零，z 按数组下标重排；返回归一化数组与包围盒宽高。
 */
export function normalizeCompositeWidgets<T extends { x: number; y: number; w: number; h: number; z: number }>(
  items: T[],
): { widgets: T[]; width: number; height: number } {
  if (items.length === 0) return { widgets: [], width: 0, height: 0 };
  const first = items[0] as T;
  let minX = first.x;
  let minY = first.y;
  for (const it of items) {
    if (it.x < minX) minX = it.x;
    if (it.y < minY) minY = it.y;
  }
  let maxR = 0;
  let maxB = 0;
  const widgets = items.map((it, idx) => {
    const nx = it.x - minX;
    const ny = it.y - minY;
    if (nx + it.w > maxR) maxR = nx + it.w;
    if (ny + it.h > maxB) maxB = ny + it.h;
    return { ...it, x: nx, y: ny, z: idx + 1 };
  });
  return { widgets, width: maxR, height: maxB };
}

/**
 * 组合落点：相对坐标 + 落点偏移 → 运行时 Widget 数组。
 * id 全部重新分配 tempId；option.groupId 按克隆语义重分配（多组件同组→新组，单组件→清空）。
 */
export function compositeToRuntime(
  widgets: WidgetJson[],
  origin: { x: number; y: number },
  namePrefix = '',
): Widget[] {
  const groupMap = new Map<string, string>();
  const groupCount = new Map<string, number>();
  for (const w of widgets) {
    const gid = (w.option as { groupId?: unknown } | undefined)?.groupId;
    if (typeof gid === 'string' && gid) groupCount.set(gid, (groupCount.get(gid) ?? 0) + 1);
  }
  return widgets.map((w) => {
    const gid = (w.option as { groupId?: unknown } | undefined)?.groupId;
    let option = (w.option ?? {}) as Widget['option'];
    if (typeof gid === 'string' && gid) {
      if ((groupCount.get(gid) ?? 0) < 2) {
        option = { ...option, groupId: undefined };
      } else {
        if (!groupMap.has(gid)) groupMap.set(gid, `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
        option = { ...option, groupId: groupMap.get(gid) };
      }
    }
    return {
      id: tempId('w'),
      tempId: tempId('w'),
      type: w.type as WidgetType,
      name: namePrefix ? `${namePrefix}-${w.name}` : w.name,
      x: Math.round(origin.x + w.x),
      y: Math.round(origin.y + w.y),
      w: w.w,
      h: w.h,
      z: w.z,
      locked: false,
      hidden: false,
      option,
      dataConfig: (w.dataConfig ?? { kind: 'static', value: {} }) as Widget['dataConfig'],
    };
  });
}
