import { describe, it, expect } from 'vitest';
import {
  buildAnnouncementBars,
  ANNOUNCE_SEPARATOR,
  type ActiveAnnouncementItem,
} from './types/announcement';

function item(partial: Partial<ActiveAnnouncementItem>): ActiveAnnouncementItem {
  return {
    id: 1,
    content: '公告内容',
    bgColor: '#12325E',
    textColor: '#E6EDF7',
    fontSize: 14,
    speed: 20,
    position: 'top',
    ...partial,
  };
}

describe('公告滚动条聚合 buildAnnouncementBars (M51)', () => {
  it('空列表返回空数组', () => {
    expect(buildAnnouncementBars([])).toEqual([]);
  });

  it('按位置分组：top 恒在 bottom 前，组内按服务端顺序拼接', () => {
    const bars = buildAnnouncementBars([
      item({ id: 2, content: '底部公告', position: 'bottom' }),
      item({ id: 1, content: '顶部一' }),
      item({ id: 3, content: '顶部二', position: 'top' }),
    ]);
    expect(bars).toHaveLength(2);
    expect(bars[0]!.position).toBe('top');
    expect(bars[0]!.content).toBe(`顶部一${ANNOUNCE_SEPARATOR}顶部二`);
    expect(bars[1]!.position).toBe('bottom');
    expect(bars[1]!.content).toBe('底部公告');
  });

  it('样式取该位置第一条公告', () => {
    const bars = buildAnnouncementBars([
      item({ content: '第一条', bgColor: '#111111', speed: 30 }),
      item({ content: '第二条', bgColor: '#222222', speed: 60 }),
    ]);
    expect(bars[0]!.bgColor).toBe('#111111');
    expect(bars[0]!.speed).toBe(30);
  });

  it('speed 与 fontSize 越界收敛回合法区间，非法值回落默认', () => {
    const bars = buildAnnouncementBars([
      item({ speed: 999, fontSize: 2 }),
      item({ speed: Number.NaN, fontSize: Number.NaN, position: 'bottom' }),
    ]);
    expect(bars[0]!.speed).toBe(120);
    expect(bars[0]!.fontSize).toBe(10);
    expect(bars[1]!.speed).toBe(20);
    expect(bars[1]!.fontSize).toBe(14);
  });

  it('非法位置值按顶部处理', () => {
    const bars = buildAnnouncementBars([item({ position: 'middle' as ActiveAnnouncementItem['position'] })]);
    expect(bars).toHaveLength(1);
    expect(bars[0]!.position).toBe('top');
  });
});
