/**
 * 组合与多选统一操作体系单测（DOC-03 / M17）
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
    createElement: () => ({
      style: {},
      setAttribute: () => {},
      removeAttribute: () => {},
    }),
  };
}

import { describe, expect, it } from 'vitest';
import type { Widget } from '@/types/widget';

const makeWidget = (id: string, type = 'stat', groupId?: string): Widget => ({
  id,
  type: type as any,
  name: `组件_${id}`,
  x: 10,
  y: 10,
  w: 200,
  h: 100,
  z: 0,
  locked: false,
  hidden: false,
  option: {
    groupId,
    style: { opacity: 1, borderRadius: 0, bgColor: 'transparent' },
  },
  dataConfig: {
    kind: 'dataset',
    datasetId: 1,
    params: { org: 'default' },
  },
});

describe('组合与多选统一操作体系 (M17)', () => {
  it('batchUpdateStyle 批量更新指定组件的样式段且不破坏未选组件', async () => {
    const { useEditorStore } = await import('@/store/editor');
    const store = useEditorStore.getState();
    const w1 = makeWidget('w-1', 'stat', 'g-1');
    const w2 = makeWidget('w-2', 'bar', 'g-1');
    const w3 = makeWidget('w-3', 'text');

    store.load(1, {
      id: 1,
      name: '测试屏',
      width: 1920,
      height: 1080,
      widgets: [w1, w2, w3],
    } as any);

    // 批量更新 w-1, w-2 的透明度与圆角
    store.batchUpdateStyle(['w-1', 'w-2'], { opacity: 0.75, borderRadius: 8, bgColor: '#112233' });

    const widgets = useEditorStore.getState().widgets;
    const res1 = widgets.find((w) => w.id === 'w-1')!;
    const res2 = widgets.find((w) => w.id === 'w-2')!;
    const res3 = widgets.find((w) => w.id === 'w-3')!;

    expect(res1.option.style?.opacity).toBe(0.75);
    expect(res1.option.style?.borderRadius).toBe(8);
    expect(res1.option.style?.bgColor).toBe('#112233');

    expect(res2.option.style?.opacity).toBe(0.75);
    expect(res2.option.style?.borderRadius).toBe(8);
    expect(res2.option.style?.bgColor).toBe('#112233');

    // 未选中的 w-3 保持原样
    expect(res3.option.style?.opacity).toBe(1);
    expect(res3.option.style?.borderRadius).toBe(0);
  });

  it('batchUpdateDataParams 批量注入公共参数', async () => {
    const { useEditorStore } = await import('@/store/editor');
    const store = useEditorStore.getState();
    const w1 = makeWidget('w-1', 'stat');
    const w2 = makeWidget('w-2', 'bar');

    store.load(1, {
      id: 1,
      name: '测试屏',
      width: 1920,
      height: 1080,
      widgets: [w1, w2],
    } as any);

    store.batchUpdateDataParams(['w-1', 'w-2'], { year: '2026', dept_id: '108' });

    const widgets = useEditorStore.getState().widgets;
    expect(widgets[0]!.dataConfig.params).toEqual({ org: 'default', year: '2026', dept_id: '108' });
    expect(widgets[1]!.dataConfig.params).toEqual({ org: 'default', year: '2026', dept_id: '108' });
  });

  it('batchUpdateDataset 批量切换数据集 ID', async () => {
    const { useEditorStore } = await import('@/store/editor');
    const store = useEditorStore.getState();
    const w1 = makeWidget('w-1', 'stat');
    const w2 = makeWidget('w-2', 'bar');

    store.load(1, {
      id: 1,
      name: '测试屏',
      width: 1920,
      height: 1080,
      widgets: [w1, w2],
    } as any);

    store.batchUpdateDataset(['w-1', 'w-2'], 99);

    const widgets = useEditorStore.getState().widgets;
    expect(widgets[0]!.dataConfig.datasetId).toBe(99);
    expect(widgets[1]!.dataConfig.datasetId).toBe(99);
  });
});
