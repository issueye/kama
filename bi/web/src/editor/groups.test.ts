import { describe, expect, it } from 'vitest';
import { groupMembersOf, groupIdOf, newGroupId, reassignGroupIdsForClones } from './groups';
import type { Widget } from '@/types/widget';

function w(id: string, groupId?: string): Widget {
  return {
    id,
    type: 'text',
    name: id,
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    z: 0,
    locked: false,
    hidden: false,
    option: groupId ? { groupId } : {},
    dataConfig: { kind: 'static', value: { text: '' } },
  };
}

describe('editor 编组纯函数', () => {
  it('groupIdOf：读取 option.groupId，未编组/脏数据回落 undefined', () => {
    expect(groupIdOf(w('a', 'g-1'))).toBe('g-1');
    expect(groupIdOf(w('a'))).toBeUndefined();
    const dirty = w('a');
    (dirty.option as { groupId?: unknown }).groupId = 123;
    expect(groupIdOf(dirty)).toBeUndefined();
    (dirty.option as { groupId?: unknown }).groupId = '';
    expect(groupIdOf(dirty)).toBeUndefined();
  });

  it('groupMembersOf：返回同组全部成员；未编组仅含自身', () => {
    const widgets = [w('a', 'g-1'), w('b', 'g-1'), w('c', 'g-2'), w('d')];
    expect(groupMembersOf(widgets, 'a').sort()).toEqual(['a', 'b']);
    expect(groupMembersOf(widgets, 'c')).toEqual(['c']);
    expect(groupMembersOf(widgets, 'd')).toEqual(['d']);
    expect(groupMembersOf(widgets, 'not-exist')).toEqual(['not-exist']);
  });

  it('newGroupId：g- 前缀且不重复', () => {
    const a = newGroupId();
    const b = newGroupId();
    expect(a).toMatch(/^g-/);
    expect(a).not.toBe(b);
  });

  it('reassignGroupIdsForClones：多成员组重新共享新 id，与原组解耦', () => {
    const clones = [w('a1', 'g-1'), w('b1', 'g-1'), w('c1', 'g-2')];
    const out = reassignGroupIdsForClones(clones);
    const gidA = groupIdOf(out[0]!);
    const gidB = groupIdOf(out[1]!);
    // a1/b1 仍同组但换了新组 id
    expect(gidA).toBeDefined();
    expect(gidA).toBe(gidB);
    expect(gidA).not.toBe('g-1');
    // 单成员组被清空
    expect(groupIdOf(out[2]!)).toBeUndefined();
  });

  it('reassignGroupIdsForClones：未编组组件原样保留，option 其余键不丢', () => {
    const clone = w('a1');
    clone.option.visible = false;
    const out = reassignGroupIdsForClones([clone]);
    expect(out[0]!.option).toEqual({ visible: false });
    const grouped = w('b1', 'g-9');
    grouped.option.title = { show: true, text: 'T', color: '#fff', fontSize: 12 };
    const out2 = reassignGroupIdsForClones([grouped, grouped]);
    for (const o of out2) {
      expect(o.option.groupId).toMatch(/^g-/);
      expect(o.option.title?.show).toBe(true);
    }
    expect(groupIdOf(out2[0]!)).toBe(groupIdOf(out2[1]!));
  });
});
