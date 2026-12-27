/**
 * 设计器 store 单测（M36）：renumber 引用复用与撤销语义。
 * 引用复用是 WidgetFrame / 图表 memo 生效的前提，一旦回归会让整屏重渲染重现，
 * 因此以 Object.is 断言锁死。
 */
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = globalThis;
}
if (typeof (globalThis as any).location === 'undefined') {
  (globalThis as any).location = { href: 'http://localhost/' };
}
if (typeof (globalThis as any).screen === 'undefined') {
  (globalThis as any).screen = { deviceXDPI: 96, logicalXDPI: 96 };
}
if (typeof (globalThis as any).document === 'undefined') {
  (globalThis as any).document = {
    documentElement: { style: {} },
    createElement: () => ({ style: {}, setAttribute: () => {}, removeAttribute: () => {} }),
  };
}

import { describe, expect, it } from 'vitest';
import type { Widget } from '@/types/widget';

const makeWidget = (id: string, z: number): Widget =>
  ({
    id,
    type: 'text',
    name: `组件_${id}`,
    x: 10,
    y: 10,
    w: 200,
    h: 100,
    z,
    locked: false,
    hidden: false,
    option: {},
    dataConfig: { kind: 'static', value: {} },
  }) as Widget;

async function loadStore(count = 4) {
  const { useEditorStore } = await import('@/store/editor');
  const widgets = Array.from({ length: count }, (_, i) => makeWidget(`w-${i + 1}`, i));
  useEditorStore.getState().load(1, {
    id: 1,
    name: '测试屏',
    width: 1920,
    height: 1080,
    widgets,
  } as any);
  return useEditorStore;
}

describe('renumber 引用复用（M36 渲染链路前提）', () => {
  it('改一个组件后，其余组件保持同一对象引用', async () => {
    const useEditorStore = await loadStore();
    const before = useEditorStore.getState().widgets;
    useEditorStore.getState().updateWidget('w-2', { name: '改名' });
    const after = useEditorStore.getState().widgets;

    expect(after[1]!.name).toBe('改名');
    expect(Object.is(after[0], before[0])).toBe(true);
    expect(Object.is(after[2], before[2])).toBe(true);
    expect(Object.is(after[3], before[3])).toBe(true);
    expect(Object.is(after[1], before[1])).toBe(false);
  });

  it('z 顺序变化时才重建受影响的对象，并重排为连续 z', async () => {
    const useEditorStore = await loadStore();
    useEditorStore.getState().select(['w-1']);
    useEditorStore.getState().reorder('top');
    const after = useEditorStore.getState().widgets;

    expect(after.map((w) => w.id)).toEqual(['w-2', 'w-3', 'w-4', 'w-1']);
    expect(after.map((w) => w.z)).toEqual([0, 1, 2, 3]);
  });

  it('新增组件不改动既有组件的对象引用', async () => {
    const useEditorStore = await loadStore();
    const before = useEditorStore.getState().widgets;
    useEditorStore.getState().addWidget('text', { x: 50, y: 60 });
    const after = useEditorStore.getState().widgets;

    expect(after).toHaveLength(5);
    for (let i = 0; i < before.length; i += 1) {
      expect(Object.is(after[i], before[i])).toBe(true);
    }
  });
});

describe('撤销语义（M36）', () => {
  it('撤销后保留仍存在的选中项，已删除的自动剔除', async () => {
    const useEditorStore = await loadStore();
    useEditorStore.getState().select(['w-2', 'w-3']);
    useEditorStore.getState().removeSelected();
    useEditorStore.getState().select(['w-1']);
    useEditorStore.getState().undo();

    const state = useEditorStore.getState();
    expect(state.widgets).toHaveLength(4);
    expect(state.selectedIds).toEqual(['w-1']);
  });

  it('撤销纯组件改动不置 screenDirty（避免多余的屏属性 PUT）', async () => {
    const useEditorStore = await loadStore();
    useEditorStore.getState().updateWidget('w-1', { name: '改名' });
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().screenDirty).toBe(false);
  });

  it('撤销屏属性改动会置 screenDirty', async () => {
    const useEditorStore = await loadStore();
    useEditorStore.getState().setScreen({ bgColor: '#123456' });
    useEditorStore.getState().updateWidget('w-1', { name: '改名' });
    // 撤到"改了屏背景但还没改组件"的那一步：屏属性与服务端基线不同
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().screenDirty).toBe(true);
  });
});

describe('视图状态（M36 Batch 2 panX/panY）', () => {
  it('panX / panY 默认初始为 0，支持 setView 自定义平移', async () => {
    const useEditorStore = await loadStore();
    expect(useEditorStore.getState().panX).toBe(0);
    expect(useEditorStore.getState().panY).toBe(0);

    useEditorStore.getState().setView({ fitWindow: false, scale: 1.2, panX: 120, panY: -50 });
    const state = useEditorStore.getState();
    expect(state.panX).toBe(120);
    expect(state.panY).toBe(-50);
    expect(state.scale).toBe(1.2);
    expect(state.fitWindow).toBe(false);
  });

  it('setView 设置 fitWindow: true 时自动将平移归零', async () => {
    const useEditorStore = await loadStore();
    useEditorStore.getState().setView({ fitWindow: false, panX: 200, panY: 300 });
    expect(useEditorStore.getState().panX).toBe(200);

    useEditorStore.getState().setView({ fitWindow: true });
    expect(useEditorStore.getState().panX).toBe(0);
    expect(useEditorStore.getState().panY).toBe(0);
    expect(useEditorStore.getState().fitWindow).toBe(true);
  });

  it('load 与 reset 自动重置平移状态', async () => {
    const useEditorStore = await loadStore();
    useEditorStore.getState().setView({ fitWindow: false, panX: 88, panY: 99 });
    useEditorStore.getState().reset();
    expect(useEditorStore.getState().panX).toBe(0);
    expect(useEditorStore.getState().panY).toBe(0);
  });
});
