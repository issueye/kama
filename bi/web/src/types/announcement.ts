/**
 * 公告管理契约类型 —— 对齐 DOC-04 §3.16。
 * 公告 = 面向大屏投放页的滚动通知条：发布 / 修改 / 停用经投放页 30s 轮询自动生效。
 */
import type { PageQuery, Rfc3339 } from './common';

/** 展示范围：全部大屏 / 指定大屏 */
export type AnnounceScope = 'all' | 'specified';

/** 悬浮滚动条位置 */
export type AnnouncePosition = 'top' | 'bottom';

/** 公告列表项 */
export interface AnnouncementItem {
  id: number;
  title: string;
  content: string;
  scope: AnnounceScope;
  /** scope=specified 时的大屏 ID 列表 */
  screenIds: number[];
  bgColor: string;
  textColor: string;
  /** 展示字号（px），10~32 */
  fontSize: number;
  /** 滚动一圈秒数，5~120 */
  speed: number;
  position: AnnouncePosition;
  /** 同位置多条公告的展示顺序，小者在前 */
  sort: number;
  /** 生效时间窗，均可空 = 长期生效 */
  startAt: Rfc3339 | null;
  endAt: Rfc3339 | null;
  status: 0 | 1;
  creatorId: number;
  createdAt: Rfc3339;
  updatedAt: Rfc3339;
}

/** 新建 / 修改公告请求体（screenIds 更新时传 null 表示不改） */
export interface AnnouncementPayload {
  title: string;
  content: string;
  scope: AnnounceScope;
  screenIds: number[] | null;
  bgColor: string;
  textColor: string;
  fontSize: number;
  speed: number;
  position: AnnouncePosition;
  sort: number;
  startAt: Rfc3339 | null;
  endAt: Rfc3339 | null;
}

/** 公告列表查询参数 */
export interface AnnouncementListReq extends PageQuery {
  keyword?: string;
  status?: number | '';
}

/** 投放页 active 接口的展示项（只含渲染所需字段） */
export interface ActiveAnnouncementItem {
  id: number;
  content: string;
  bgColor: string;
  textColor: string;
  fontSize: number;
  speed: number;
  position: AnnouncePosition;
}

/** 同位置公告聚合后的一条滚动条渲染模型 */
export interface AnnouncementBarModel {
  position: AnnouncePosition;
  /** 该位置全部公告按序拼接的内容（分隔符连接，供无缝滚动复制） */
  content: string;
  bgColor: string;
  textColor: string;
  fontSize: number;
  speed: number;
}

/** 多条公告的分隔符 */
export const ANNOUNCE_SEPARATOR = '\u3000\u3000\u25c6\u3000\u3000';

/** 取值边界（与后端校验一致） */
export const ANNOUNCE_SPEED_MIN = 5;
export const ANNOUNCE_SPEED_MAX = 120;
export const ANNOUNCE_SPEED_DEFAULT = 20;
export const ANNOUNCE_FONT_MIN = 10;
export const ANNOUNCE_FONT_MAX = 32;
export const ANNOUNCE_FONT_DEFAULT = 14;

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * 把投放页拉到的公告按位置聚合为滚动条渲染模型：
 * - top 恒在 bottom 前；同位置按服务端顺序（sort 升序）拼接内容；
 * - 样式取该位置第一条公告；
 * - speed / fontSize 越界时收敛回合法区间。
 */
export function buildAnnouncementBars(items: ActiveAnnouncementItem[]): AnnouncementBarModel[] {
  const groups = new Map<AnnouncePosition, ActiveAnnouncementItem[]>();
  for (const item of items) {
    const position: AnnouncePosition = item.position === 'bottom' ? 'bottom' : 'top';
    const group = groups.get(position);
    if (group) group.push(item);
    else groups.set(position, [item]);
  }
  const bars: AnnouncementBarModel[] = [];
  for (const position of ['top', 'bottom'] as AnnouncePosition[]) {
    const group = groups.get(position);
    if (!group || group.length === 0) continue;
    const first = group[0]!;
    bars.push({
      position,
      content: group.map((g) => g.content).join(ANNOUNCE_SEPARATOR),
      bgColor: first.bgColor,
      textColor: first.textColor,
      fontSize: clamp(first.fontSize, ANNOUNCE_FONT_MIN, ANNOUNCE_FONT_MAX, ANNOUNCE_FONT_DEFAULT),
      speed: clamp(first.speed, ANNOUNCE_SPEED_MIN, ANNOUNCE_SPEED_MAX, ANNOUNCE_SPEED_DEFAULT),
    });
  }
  return bars;
}
