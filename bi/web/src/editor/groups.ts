/**
 * 设计器编组（Group）纯函数：groupId 存于 widget.option.groupId（后端 option JSON 透传，零迁移）。
 * 同组组件点击整组选中、拖动整组位移；复制/副本的 groupId 必须重新分配，避免克隆体与原组联动。
 */
import type { Widget } from '@/types/widget';

/** 读取组件的编组 id（未编组返回 undefined；容错任意 option 数据） */
export function groupIdOf(widget: Widget): string | undefined {
  const gid = (widget.option as { groupId?: unknown } | undefined)?.groupId;
  return typeof gid === 'string' && gid ? gid : undefined;
}

/** 组内全部成员 id（含传入成员本身；组件未编组时返回仅含其自身的数组） */
export function groupMembersOf(widgets: Widget[], widgetId: string): string[] {
  const target = widgets.find((w) => w.id === widgetId);
  const gid = target ? groupIdOf(target) : undefined;
  if (!gid) return [widgetId];
  return widgets.filter((w) => groupIdOf(w) === gid).map((w) => w.id);
}

/** 新编组 id：`g-` 前缀 + 时间戳36进制 + 随机段，与组件 tempId（`w-` 前缀）区分 */
export function newGroupId(): string {
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 克隆组件（复制副本/粘贴）的组 id 重分配：
 * - 克隆集合内同组 ≥2 个成员 → 分配一个全新的共享组 id（克隆体自成一组）；
 * - 克隆集合内该组仅 1 个成员 → 清空 groupId（单组件成组无意义）；
 * - 未编组的克隆保持 undefined；option 其余键原样保留。
 */
export function reassignGroupIdsForClones<T extends Widget>(clones: T[]): T[] {
  const countByGid = new Map<string, number>();
  for (const c of clones) {
    const gid = groupIdOf(c);
    if (gid) countByGid.set(gid, (countByGid.get(gid) ?? 0) + 1);
  }
  const mapped = new Map<string, string>();
  return clones.map((c) => {
    const gid = groupIdOf(c);
    if (!gid) return c;
    if ((countByGid.get(gid) ?? 0) < 2) {
      return { ...c, option: { ...c.option, groupId: undefined } };
    }
    if (!mapped.has(gid)) mapped.set(gid, newGroupId());
    return { ...c, option: { ...c.option, groupId: mapped.get(gid) } };
  });
}
