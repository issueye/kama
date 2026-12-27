/**
 * 撤销重做栈单测（M36）：语义合并键 coalesce 与浅拷贝安全性。
 * 其中「快照隔离」两条是移除 structuredClone 的唯一防线——若失败必须回滚为深克隆。
 */
import { describe, expect, it, vi } from 'vitest';
import { COALESCE_WINDOW_MS, HistoryStack, type EditorSnapshot } from './history';
import type { Widget } from '@/types/widget';

const makeWidget = (id: string, patch: Partial<Widget> = {}): Widget =>
  ({
    id,
    type: 'text',
    name: `组件_${id}`,
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    z: 0,
    locked: false,
    hidden: false,
    option: {},
    dataConfig: { kind: 'static', value: {} },
    ...patch,
  }) as Widget;

const snapshot = (widgets: Widget[]): EditorSnapshot => ({ widgets, screen: null });

/** 栈深：canUndo 为真的次数 + 1（初始快照） */
function depthOf(stack: HistoryStack): number {
  let steps = 0;
  while (stack.canUndo) {
    stack.undo();
    steps += 1;
  }
  while (stack.canRedo) stack.redo();
  return steps + 1;
}

describe('HistoryStack 语义合并（M36）', () => {
  it('相同 mergeKey 的连续 push 在时间窗内只占一步', () => {
    const stack = new HistoryStack();
    stack.clear(snapshot([makeWidget('w-1')]));
    for (let i = 1; i <= 20; i += 1) {
      stack.push(snapshot([makeWidget('w-1', { name: '标'.repeat(i) })]), 'option:w-1:title');
    }
    expect(depthOf(stack)).toBe(2);
    // 合并后栈顶保留的是最后一次的值
    const top = stack.undo();
    stack.redo();
    expect(top?.widgets[0]?.name).toBe('组件_w-1');
  });

  it('mergeKey 变化立即开新步', () => {
    const stack = new HistoryStack();
    stack.clear(snapshot([makeWidget('w-1')]));
    stack.push(snapshot([makeWidget('w-1', { name: 'a' })]), 'option:w-1:title');
    stack.push(snapshot([makeWidget('w-1', { name: 'b' })]), 'option:w-1:title');
    stack.push(snapshot([makeWidget('w-1', { w: 200 })]), 'option:w-1:style');
    expect(depthOf(stack)).toBe(3);
  });

  it('超出时间窗后同键也开新步', () => {
    vi.useFakeTimers();
    try {
      const stack = new HistoryStack();
      stack.clear(snapshot([makeWidget('w-1')]));
      stack.push(snapshot([makeWidget('w-1', { name: 'a' })]), 'option:w-1:title');
      vi.advanceTimersByTime(COALESCE_WINDOW_MS + 1);
      stack.push(snapshot([makeWidget('w-1', { name: 'b' })]), 'option:w-1:title');
      expect(depthOf(stack)).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('无 mergeKey 时每次 push 都是独立一步', () => {
    const stack = new HistoryStack();
    stack.clear(snapshot([makeWidget('w-1')]));
    stack.push(snapshot([makeWidget('w-1', { x: 1 })]));
    stack.push(snapshot([makeWidget('w-1', { x: 2 })]));
    stack.push(snapshot([makeWidget('w-1', { x: 3 })]));
    expect(depthOf(stack)).toBe(4);
  });

  it('撤销到中间后的改动不篡改历史，而是开新步丢弃 redo 分支', () => {
    const stack = new HistoryStack();
    stack.clear(snapshot([makeWidget('w-1', { x: 0 })]));
    stack.push(snapshot([makeWidget('w-1', { x: 1 })]), 'rect:w-1:x');
    stack.push(snapshot([makeWidget('w-1', { x: 2 })]));
    stack.undo();
    // 与栈顶同键，但当前不在栈顶：必须新开一步而不是覆盖
    stack.push(snapshot([makeWidget('w-1', { x: 9 })]), 'rect:w-1:x');
    expect(stack.canRedo).toBe(false);
    const back = stack.undo();
    expect(back?.widgets[0]?.x).toBe(1);
  });

  it('beginBatch 期间的连续 push 仍合并为一步，endBatch 后恢复独立', () => {
    const stack = new HistoryStack();
    stack.clear(snapshot([makeWidget('w-1')]));
    stack.beginBatch();
    stack.push(snapshot([makeWidget('w-1', { x: 1 })]));
    stack.push(snapshot([makeWidget('w-1', { x: 2 })]));
    stack.push(snapshot([makeWidget('w-1', { x: 3 })]));
    stack.endBatch();
    expect(depthOf(stack)).toBe(2);
    stack.push(snapshot([makeWidget('w-1', { x: 4 })]));
    expect(depthOf(stack)).toBe(3);
  });
});

describe('HistoryStack 快照隔离（浅拷贝安全护栏）', () => {
  it('调用方后续改动传入的数组不污染栈内快照', () => {
    const stack = new HistoryStack();
    const widgets = [makeWidget('w-1')];
    stack.clear(snapshot(widgets));
    stack.push(snapshot([...widgets, makeWidget('w-2')]));
    // 调用方原地改动自己持有的数组
    widgets.push(makeWidget('w-3'));
    widgets.length = 0;
    const back = stack.undo();
    expect(back?.widgets).toHaveLength(1);
    expect(back?.widgets[0]?.id).toBe('w-1');
  });

  it('undo 取回的快照被追加/删除元素后，再次 undo/redo 结果不变', () => {
    const stack = new HistoryStack();
    stack.clear(snapshot([makeWidget('w-1')]));
    stack.push(snapshot([makeWidget('w-1'), makeWidget('w-2')]));
    const first = stack.undo();
    first?.widgets.push(makeWidget('w-hack'));
    expect(stack.redo()?.widgets).toHaveLength(2);
    expect(stack.undo()?.widgets).toHaveLength(1);
  });
});
