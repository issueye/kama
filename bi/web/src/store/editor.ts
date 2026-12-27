/**
 * 设计器状态（DOC-03 §4.2 EditorState）。
 * 关键约定：widgets 数组顺序即 z 的规范化顺序；拖拽/缩放过程走 preview 局部态不进 store，
 * pointerup 一次性 commit；option 深合并避免面板回填覆盖无关键。
 */
import { create } from 'zustand';
import { HistoryStack, type EditorSnapshot } from '@/editor/history';
import {
  alignTo,
  clampRect,
  distribute,
  MIN_SIZE,
  roundToGrid,
  type AlignMode,
  type DistributeAxis,
  type GuideLine,
} from '@/editor/geometry';
import { groupIdOf, newGroupId, reassignGroupIdsForClones } from '@/editor/groups';
import { getWidgetDef, nextWidgetName } from '@/widgets/registry-core';
import type { ScreenMeta, ScreenDetail } from '@/types/screen';
import type { DataConfig, Widget, WidgetOption, WidgetType } from '@/types/widget';
import { toWidgetPayload, type WidgetPayload } from '@/types/widget';
import { tempId as newTempId } from '@/utils/id';

export interface EditorState {
  screenId: number | null;
  screen: ScreenMeta | null;
  /** 有序：数组顺序即 z（0..n-1） */
  widgets: Widget[];
  selectedIds: string[];
  /** 显示缩放（0.25~2） */
  scale: number;
  fitWindow: boolean;
  /** 视口平移偏移量（逻辑像素，不进 history） */
  panX: number;
  panY: number;
  showGrid: boolean;
  snapEnabled: boolean;
  dirty: boolean;
  /** 屏属性（背景/尺寸/主题等）相对服务端是否被改动；与 dirty（组件域）分离，避免组件保存掩盖屏属性 PUT */
  screenDirty: boolean;
  /** 拖拽预览态（不进 history） */
  previewRects: Record<string, { x: number; y: number; w: number; h: number }> | null;
  guideLines: GuideLine[];

  canUndo: boolean;
  canRedo: boolean;

  load: (screenId: number, detail: ScreenDetail) => void;
  reset: () => void;

  select: (ids: string[], additive?: boolean) => void;
  addWidget: (type: WidgetType, pos: { x: number; y: number }) => void;
  /** 粘贴/批量追加：入库 + 选中 + 一次历史 */
  appendWidgets: (clones: Widget[]) => void;
  updateWidget: (id: string, patch: Partial<Widget>, opts?: { history?: boolean }) => void;
  updateOption: (id: string, patch: WidgetOption) => void;
  /** 批量更新多个组件的 option（深合并，记录一次历史） */
  batchUpdateOptions: (ids: string[], patch: WidgetOption) => void;
  /** 批量更新多个组件的 style 样式段 */
  batchUpdateStyle: (ids: string[], stylePatch: Partial<import('@/types/widget').WidgetStyleOption>) => void;
  /** 批量更新多个数据组件的公共参数 */
  batchUpdateDataParams: (ids: string[], params: Record<string, string>) => void;
  /** 批量修改多个组件绑定的数据集 ID */
  batchUpdateDataset: (ids: string[], datasetId: number) => void;
  updateDataConfig: (id: string, dataConfig: DataConfig) => void;
  updateRect: (id: string, rect: { x?: number; y?: number; w?: number; h?: number }) => void;
  /** 拖拽预览：只写 previewRects，pointerup 时 commitPreview 一次入库 + 一次 history */
  setPreview: (rects: Record<string, { x: number; y: number; w: number; h: number }> | null, lines?: GuideLine[]) => void;
  commitPreview: (opts?: { grid?: boolean }) => void;
  moveSelected: (dx: number, dy: number) => void;
  removeSelected: () => void;
  duplicateSelected: () => void;
  reorder: (action: 'up' | 'down' | 'top' | 'bottom') => void;
  moveLayer: (sourceId: string, targetId: string, placement: 'before' | 'after') => void;
  toggleLock: (id: string) => void;
  toggleHidden: (id: string) => void;
  alignSelected: (mode: AlignMode) => void;
  distributeSelected: (axis: DistributeAxis) => void;
  /** 编组：≥2 个选中组件共享同一 groupId（点击整组选中、拖动整组位移） */
  groupSelected: () => void;
  /** 取消编组：清除所选组件的 groupId */
  ungroupSelected: () => void;
  setScreen: (patch: Partial<ScreenMeta>) => void;
  /** 屏属性 PUT 成功后清除屏级脏标记 */
  markScreenSaved: () => void;
  setView: (patch: { scale?: number; fitWindow?: boolean; panX?: number; panY?: number; showGrid?: boolean; snapEnabled?: boolean }) => void;
  beginBatch: () => void;
  endBatch: () => void;
  undo: () => void;
  redo: () => void;

  /** 保存载荷：数组顺序规范为连续 z（DOC-02 §5.9） */
  snapshotForSave: () => WidgetPayload[];
  /** 保存成功后回填 serverId（tempId → id），并清脏 */
  applySavedIds: (saved: Array<{ id: number; tempId?: string; name?: string }>) => void;
}

const history = new HistoryStack();

/**
 * 浅合并策略键（M55 策略表化）：补丁只覆盖给出的子键，未提及的兄弟键保留；
 * 不在表内的键一律整体替换（chart 透传段等），由各私有 Config 自行展开完整对象。
 * 新增需要子键合并的分组键时，在此登记即可（DOC-06 §1）。
 */
const MERGE_KEYS: ReadonlySet<string> = new Set(['title', 'style', 'entrance', 'scatter', 'flight']);

/** option 浅层深合并：MERGE_KEYS 内的键一层子键覆盖，其余整体替换（避免面板把透传配置搅碎） */
function mergeOption(base: WidgetOption, patch: WidgetOption): WidgetOption {
  const out: WidgetOption = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (MERGE_KEYS.has(key) && typeof value === 'object' && value !== null) {
      out[key] = { ...(out[key] as Record<string, unknown>), ...(value as Record<string, unknown>) } as never;
    } else {
      out[key] = value as never;
    }
  }
  return out;
}

/**
 * 依据数组顺序重排 z。
 * z 已正确的组件复用原对象引用——这是 WidgetFrame/图表 memo 生效的前提：
 * 若无条件展开成新对象，改一个组件的名字会让全部组件引用失效，
 * 导致整屏重渲染并对每个 ECharts 实例重复 setOption。
 */
function renumber(widgets: Widget[]): Widget[] {
  let changed = false;
  const next = widgets.map((widget, index) => {
    if (widget.z === index) return widget;
    changed = true;
    return { ...widget, z: index };
  });
  return changed ? next : widgets;
}

const initial = {
  screenId: null,
  screen: null,
  widgets: [],
  selectedIds: [],
  scale: 0.5,
  fitWindow: true,
  panX: 0,
  panY: 0,
  showGrid: true,
  snapEnabled: true,
  dirty: false,
  screenDirty: false,
  previewRects: null,
  guideLines: [],
  canUndo: false,
  canRedo: false,
};

export const useEditorStore = create<EditorState>((set, get) => {
  /** 服务端屏属性基线：undo/redo 后据此判定 screenDirty，避免撤销纯组件改动触发多余的屏 PUT */
  let screenBaseline: ScreenMeta | null = null;

  /** 统一的变更入口：mutate widgets → 置脏 → 推快照（非批量时） */
  const commit = (
    mutate: (widgets: Widget[]) => Widget[],
    opts?: { history?: boolean; screen?: ScreenMeta | null; mergeKey?: string },
  ): void => {
    const state = get();
    const widgets = renumber(mutate(state.widgets));
    set({ widgets, dirty: true });
    if (opts?.history !== false) {
      history.push({ widgets, screen: opts?.screen !== undefined ? opts.screen : state.screen }, opts?.mergeKey);
      set({ canUndo: history.canUndo, canRedo: history.canRedo });
    }
  };

  /** 语义合并键：同一组件同一组 patch 键的连续改动合并为一步撤销 */
  const optionKey = (action: string, id: string, patch: object): string =>
    `${action}:${id}:${Object.keys(patch).sort().join(',')}`;

  /**
   * dataConfig 是整体替换语义，patch 键恒定，需按实际差异定位改动字段：
   * 连续输入同一个查询参数合并为一步，切换字段映射则开新步。
   */
  const changedKeys = (prev: object | undefined, next: object): string =>
    Object.keys({ ...prev, ...next })
      .filter(
        (key) =>
          JSON.stringify((prev as Record<string, unknown> | undefined)?.[key]) !==
          JSON.stringify((next as Record<string, unknown>)[key]),
      )
      .sort()
      .join(',');

  return {
    ...initial,

    load: (screenId, detail) => {
      const widgets = renumber(detail.widgets);
      const snapshot: EditorSnapshot = { widgets, screen: detail };
      history.clear(snapshot);
      screenBaseline = detail;
      set({
        screenId,
        screen: detail,
        widgets,
        selectedIds: [],
        panX: 0,
        panY: 0,
        dirty: false,
        screenDirty: false,
        previewRects: null,
        guideLines: [],
        canUndo: false,
        canRedo: false,
      });
    },

    reset: () => {
      history.clear();
      screenBaseline = null;
      set({ ...initial });
    },

    select: (ids, additive) => {
      const { selectedIds } = get();
      if (!additive) {
        set({ selectedIds: ids });
        return;
      }
      const next = new Set(selectedIds);
      for (const id of ids) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      set({ selectedIds: [...next] });
    },

    addWidget: (type, pos) => {
      const { widgets } = get();
      const def = getWidgetDef(type);
      const defaults = def.defaults();
      const widget: Widget = {
        id: newTempId(),
        tempId: undefined,
        type,
        name: nextWidgetName(type, widgets.map((w) => w.name)),
        x: Math.round(pos.x),
        y: Math.round(pos.y),
        w: def.size.w,
        h: def.size.h,
        z: 0,
        locked: false,
        hidden: false,
        option: defaults.option,
        dataConfig: defaults.dataConfig,
      };
      widget.tempId = widget.id;
      commit((list) => [...list, widget]);
      set({ selectedIds: [widget.id] });
    },

    appendWidgets: (clones) => {
      if (clones.length === 0) return;
      commit((list) => [...list, ...clones.map((c) => ({ ...c, z: 0 }))]);
      set({ selectedIds: clones.map((c) => c.id) });
    },

    updateWidget: (id, patch, opts) => {
      commit((list) => list.map((w) => (w.id === id ? { ...w, ...patch } : w)), {
        history: opts?.history,
        mergeKey: optionKey('widget', id, patch),
      });
    },

    updateOption: (id, patch) => {
      commit((list) => list.map((w) => (w.id === id ? { ...w, option: mergeOption(w.option, patch) } : w)), {
        mergeKey: optionKey('option', id, patch),
      });
    },

    batchUpdateOptions: (ids, patch) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commit((list) => list.map((w) => (idSet.has(w.id) ? { ...w, option: mergeOption(w.option, patch) } : w)), {
        mergeKey: optionKey('batchOption', ids.join('+'), patch),
      });
    },

    batchUpdateStyle: (ids, stylePatch) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commit(
        (list) =>
          list.map((w) =>
            idSet.has(w.id)
              ? { ...w, option: { ...w.option, style: { ...(w.option.style ?? {}), ...stylePatch } } }
              : w,
          ),
        { mergeKey: optionKey('batchStyle', ids.join('+'), stylePatch) },
      );
    },

    batchUpdateDataParams: (ids, params) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commit(
        (list) =>
          list.map((w) => {
            if (!idSet.has(w.id) || w.dataConfig.kind !== 'dataset') return w;
            return {
              ...w,
              dataConfig: {
                ...w.dataConfig,
                params: { ...(w.dataConfig.params ?? {}), ...params },
              },
            };
          }),
        { mergeKey: optionKey('batchParams', ids.join('+'), params) },
      );
    },

    batchUpdateDataset: (ids, datasetId) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      commit((list) =>
        list.map((w) => {
          if (!idSet.has(w.id)) return w;
          if (w.dataConfig.kind === 'dataset') {
            return {
              ...w,
              dataConfig: {
                ...w.dataConfig,
                datasetId,
              },
            };
          }
          return {
            ...w,
            dataConfig: {
              kind: 'dataset',
              datasetId,
              params: {},
            },
          };
        }),
      );
    },

    updateDataConfig: (id, dataConfig) => {
      const prev = get().widgets.find((w) => w.id === id)?.dataConfig;
      const diff = changedKeys(prev, dataConfig);
      commit((list) => list.map((w) => (w.id === id ? { ...w, dataConfig } : w)), {
        mergeKey: diff === '' ? undefined : `dataConfig:${id}:${diff}`,
      });
    },

    updateRect: (id, rect) => {
      const { screen } = get();
      commit(
        (list) =>
          list.map((w) =>
            w.id === id
              ? { ...w, ...clampRect({ x: w.x, y: w.y, w: w.w, h: w.h, ...rect }, screen?.width ?? 1920, screen?.height ?? 1080) }
              : w,
          ),
        { mergeKey: optionKey('rect', id, rect) },
      );
    },

    setPreview: (rects, lines = []) => set({ previewRects: rects, guideLines: lines }),

    commitPreview: (opts) => {
      const { previewRects, widgets, screen, showGrid, snapEnabled } = get();
      if (!previewRects) return;
      const useGrid = (opts?.grid ?? showGrid) && !snapEnabled;
      const next = widgets.map((w) => {
        const rect = previewRects[w.id];
        if (!rect) return w;
        const snapped = useGrid
          ? { x: roundToGrid(rect.x, 10), y: roundToGrid(rect.y, 10), w: rect.w, h: rect.h }
          : rect;
        // 拖拽增量为 scale 除法可能产生小数，后端 int 字段反序列化会 400，统一取整
        const clamped = clampRect(snapped, screen?.width ?? 1920, screen?.height ?? 1080);
        return { ...w, ...clamped, x: Math.round(clamped.x), y: Math.round(clamped.y), w: Math.round(clamped.w), h: Math.round(clamped.h) };
      });
      set({ previewRects: null, guideLines: [] });
      commit(() => next);
    },

    moveSelected: (dx, dy) => {
      const { selectedIds, screen, widgets } = get();
      if (selectedIds.length === 0) return;
      const locked = new Set(widgets.filter((w) => w.locked).map((w) => w.id));
      const movable = selectedIds.filter((id) => !locked.has(id));
      if (movable.length === 0) return;
      commit((list) =>
        list.map((w) => {
          if (!movable.includes(w.id)) return w;
          return { ...w, ...clampRect({ x: w.x + dx, y: w.y + dy, w: w.w, h: w.h }, screen?.width ?? 1920, screen?.height ?? 1080) };
        }),
      );
    },

    removeSelected: () => {
      const { selectedIds, widgets } = get();
      const locked = new Set(widgets.filter((w) => w.locked).map((w) => w.id));
      const removable = selectedIds.filter((id) => !locked.has(id));
      if (removable.length === 0) return;
      commit((list) => list.filter((w) => !removable.includes(w.id)));
      set({ selectedIds: [] });
    },

    duplicateSelected: () => {
      const { selectedIds, widgets } = get();
      const clones: Widget[] = widgets
        .filter((w) => selectedIds.includes(w.id) && !w.locked)
        .map((w, i) => ({
          ...structuredClone(w),
          id: newTempId(),
          tempId: undefined,
          serverId: undefined,
          name: `${w.name} 副本${i > 0 ? i + 1 : ''}`,
          x: w.x + 20,
          y: w.y + 20,
        }));
      if (clones.length === 0) return;
      for (const clone of clones) clone.tempId = clone.id;
      // 副本组 id 重分配：与原组解耦（多成员副本自成一组，单成员副本不再编组）
      const decoupled = reassignGroupIdsForClones(clones);
      commit((list) => [...list, ...decoupled]);
      set({ selectedIds: decoupled.map((c) => c.id) });
    },

    reorder: (action) => {
      const { selectedIds } = get();
      if (selectedIds.length === 0) return;
      const selectedSet = new Set(selectedIds);
      commit((list) => {
        const arr = [...list];
        if (action === 'top') {
          const selected = arr.filter((w) => selectedSet.has(w.id));
          return [...arr.filter((w) => !selectedSet.has(w.id)), ...selected];
        }
        if (action === 'bottom') {
          const selected = arr.filter((w) => selectedSet.has(w.id));
          return [...selected, ...arr.filter((w) => !selectedSet.has(w.id))];
        }
        const shift = action === 'up' ? 1 : -1;
        // 从选中项的对应端开始逐个与相邻未选中项交换，保证多选整体平移一层
        const indices = arr.map((w, i) => (selectedSet.has(w.id) ? i : -1)).filter((i) => i >= 0);
        const order = shift === 1 ? [...indices].reverse() : indices;
        for (const i of order) {
          const j = i + shift;
          const target = arr[j];
          if (!target || selectedSet.has(target.id)) continue;
          const current = arr[i];
          if (!current) continue;
          arr[i] = target;
          arr[j] = current;
        }
        return arr;
      });
    },

    moveLayer: (sourceId, targetId, placement) => {
      if (!sourceId || !targetId || sourceId === targetId) return;
      commit((list) => {
        // UI 视图是逆序的：list[0] 是最底 (z=0)，list[last] 是最顶 (z=max)
        // 在 UI 倒序视图中：reversed[0] 是最顶，reversed[last] 是最底
        const reversed = [...list].reverse();
        const srcIdx = reversed.findIndex((w) => w.id === sourceId);
        const tgtIdx = reversed.findIndex((w) => w.id === targetId);
        if (srcIdx === -1 || tgtIdx === -1 || srcIdx === tgtIdx) return list;

        const [item] = reversed.splice(srcIdx, 1);
        if (!item) return list;

        // 重新计算在删除原元素后的 target 索引
        const newTgtIdx = reversed.findIndex((w) => w.id === targetId);
        const insertIdx = placement === 'before' ? newTgtIdx : newTgtIdx + 1;
        reversed.splice(insertIdx, 0, item);

        // 重新翻转回真实正序存储，并重新对齐 z 属性
        const nextWidgets = [...reversed].reverse().map((w, i) => ({ ...w, z: i }));
        return nextWidgets;
      });
    },

    toggleLock: (id) => get().updateWidget(id, { locked: !get().widgets.find((w) => w.id === id)?.locked }),
    toggleHidden: (id) => get().updateWidget(id, { hidden: !get().widgets.find((w) => w.id === id)?.hidden }),

    alignSelected: (mode) => {
      const { selectedIds, widgets, screen } = get();
      const selected = widgets.filter((w) => selectedIds.includes(w.id));
      if (selected.length === 0) return;
      const canvasRect = { x: 0, y: 0, w: screen?.width ?? 1920, h: screen?.height ?? 1080 };
      const aligned = alignTo(
        selected.map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h })),
        mode,
        selected.length === 1 ? canvasRect : boundsOf(selected),
      );
      const patchById = new Map<string, { x: number; y: number }>();
      selected.forEach((w, i) => {
        const rect = aligned[i];
        if (rect) patchById.set(w.id, { x: rect.x, y: rect.y });
      });
      commit((list) => list.map((w) => (patchById.has(w.id) ? { ...w, ...patchById.get(w.id) } : w)));
    },

    distributeSelected: (axis) => {
      const { selectedIds, widgets } = get();
      const selected = widgets.filter((w) => selectedIds.includes(w.id));
      if (selected.length < 3) return;
      const distributed = distribute(
        selected.map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h })),
        axis,
      );
      const patchById = new Map<string, { x?: number; y?: number }>();
      selected.forEach((w, i) => {
        const rect = distributed[i];
        if (!rect) return;
        patchById.set(w.id, axis === 'h' ? { x: rect.x } : { y: rect.y });
      });
      commit((list) => list.map((w) => (patchById.has(w.id) ? { ...w, ...patchById.get(w.id) } : w)));
    },

    groupSelected: () => {
      const { selectedIds } = get();
      if (selectedIds.length < 2) return;
      const gid = newGroupId();
      const ids = new Set(selectedIds);
      commit((list) =>
        list.map((w) => (ids.has(w.id) ? { ...w, option: { ...w.option, groupId: gid } } : w)),
      );
    },

    ungroupSelected: () => {
      const { selectedIds } = get();
      const ids = new Set(selectedIds);
      commit((list) =>
        list.map((w) => (ids.has(w.id) && groupIdOf(w) ? { ...w, option: { ...w.option, groupId: undefined } } : w)),
      );
    },

    setScreen: (patch) => {
      const { screen, widgets } = get();
      if (!screen) return;
      const next = { ...screen, ...patch };
      set({ screen: next, dirty: true, screenDirty: true });
      history.push({ widgets, screen: next }, optionKey('screen', 'root', patch));
      set({ canUndo: history.canUndo, canRedo: history.canRedo });
    },

    markScreenSaved: () => {
      screenBaseline = get().screen;
      set({ screenDirty: false });
    },

    setView: (patch) =>
      set({
        ...patch,
        ...(patch.fitWindow ? { panX: 0, panY: 0 } : {}),
      }),

    beginBatch: () => history.beginBatch(),
    endBatch: () => history.endBatch(),

    undo: () => {
      const snapshot = history.undo();
      if (!snapshot) return;
      applySnapshot(set, get, snapshot, screenBaseline);
    },

    redo: () => {
      const snapshot = history.redo();
      if (!snapshot) return;
      applySnapshot(set, get, snapshot, screenBaseline);
    },

    snapshotForSave: () => get().widgets.map(toWidgetPayload),

    applySavedIds: (saved) => {
      const { widgets } = get();
      const byTemp = new Map(saved.filter((s) => s.tempId).map((s) => [s.tempId as string, s.id]));
      const next = widgets.map((w) => {
        const newId = w.tempId ? byTemp.get(w.tempId) : undefined;
        return newId !== undefined ? { ...w, serverId: newId } : w;
      });
      set({ widgets: next, dirty: false });
    },
  };
});

/**
 * 撤销/重做的落地：保留仍存在的选中项（连续撤销时手感），
 * screenDirty 仅在快照屏属性与服务端基线不同时置位——撤销纯组件改动不该触发屏属性 PUT。
 */
function applySnapshot(
  set: (patch: Partial<EditorState>) => void,
  get: () => EditorState,
  snapshot: EditorSnapshot,
  baseline: ScreenMeta | null,
): void {
  const alive = new Set(snapshot.widgets.map((w) => w.id));
  set({
    widgets: snapshot.widgets,
    screen: snapshot.screen,
    dirty: true,
    screenDirty: snapshot.screen !== baseline,
    selectedIds: get().selectedIds.filter((id) => alive.has(id)),
    canUndo: history.canUndo,
    canRedo: history.canRedo,
  });
}

function boundsOf(rects: Array<{ x: number; y: number; w: number; h: number }>): { x: number; y: number; w: number; h: number } {
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.w));
  const maxY = Math.max(...rects.map((r) => r.y + r.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export { MIN_SIZE };
