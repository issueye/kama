/**
 * Delphi 风格组件事件与动作调度引擎（useWidgetEvents）。
 * 负责大屏运行态的事件触发、组件动态显隐（show/hide/toggle）、数据联动刷新、超链接与通知调度，
 * 并全量向「事件管线（Event Pipeline）」非可视组件广播事件流。
 */
import { create } from 'zustand';
import type { QueryResult } from '@/types/dataset';
import type { EventPacket, EventPipelineOption, PipelineRule, Widget, WidgetAction, WidgetEventType } from '@/types/widget';
import { useEditorStore } from '@/store/editor';

export interface ToastMessage {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  timestamp: number;
}

export interface RuntimeDatasetEntry {
  result?: QueryResult;
  loading: boolean;
  error?: string;
  updatedAt?: number;
}

interface RuntimeEventState {
  /** 运行态组件显隐覆盖表（widgetId -> boolean） */
  visibilityMap: Record<string, boolean>;
  /** 组件刷新版本号计数器（widgetId -> number） */
  refreshCounters: Record<string, number>;
  /** 全局运行时数据集组件数据池（datasetWidgetId -> RuntimeDatasetEntry） */
  datasetPool: Record<string, RuntimeDatasetEntry>;
  /** 全局 Toast 消息列表 */
  toasts: ToastMessage[];
  /** 全局事件流记录（保留最近 50 条供事件管线监视器消费） */
  eventStream: EventPacket[];

  showWidget: (widgetId: string) => void;
  hideWidget: (widgetId: string) => void;
  toggleWidget: (widgetId: string) => void;
  refreshWidget: (widgetId: string) => void;
  setDatasetResult: (widgetId: string, result: QueryResult) => void;
  setDatasetLoading: (widgetId: string, loading: boolean) => void;
  setDatasetError: (widgetId: string, error?: string) => void;
  addToast: (message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
  removeToast: (id: string) => void;
  addEventPacket: (packet: EventPacket) => void;
  clearEventStream: () => void;
  resetRuntime: () => void;
}

export const useRuntimeStore = create<RuntimeEventState>((set) => ({
  visibilityMap: {},
  refreshCounters: {},
  datasetPool: {},
  toasts: [],
  eventStream: [],

  showWidget: (id) =>
    set((state) => ({
      visibilityMap: { ...state.visibilityMap, [id]: true },
    })),

  hideWidget: (id) =>
    set((state) => ({
      visibilityMap: { ...state.visibilityMap, [id]: false },
    })),

  toggleWidget: (id) =>
    set((state) => {
      const current = state.visibilityMap[id] ?? true;
      return {
        visibilityMap: { ...state.visibilityMap, [id]: !current },
      };
    }),

  refreshWidget: (id) =>
    set((state) => ({
      refreshCounters: {
        ...state.refreshCounters,
        [id]: (state.refreshCounters[id] ?? 0) + 1,
      },
    })),

  setDatasetResult: (id, result) =>
    set((state) => ({
      datasetPool: {
        ...state.datasetPool,
        [id]: { result, loading: false, updatedAt: Date.now() },
      },
    })),

  setDatasetLoading: (id, loading) =>
    set((state) => ({
      datasetPool: {
        ...state.datasetPool,
        [id]: { ...state.datasetPool[id], loading },
      },
    })),

  setDatasetError: (id, error) =>
    set((state) => ({
      datasetPool: {
        ...state.datasetPool,
        [id]: { ...state.datasetPool[id], loading: false, error },
      },
    })),

  addToast: (message, type = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({
      toasts: [...state.toasts, { id, message, type, timestamp: Date.now() }],
    }));
    setTimeout(() => {
      useRuntimeStore.getState().removeToast(id);
    }, 3500);
  },

  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  addEventPacket: (packet) =>
    set((state) => {
      // 保持最新 50 条
      const nextStream = [packet, ...state.eventStream].slice(0, 50);
      return { eventStream: nextStream };
    }),

  clearEventStream: () => set({ eventStream: [] }),

  resetRuntime: () =>
    set({
      visibilityMap: {},
      refreshCounters: {},
      datasetPool: {},
      toasts: [],
      eventStream: [],
    }),
}));

/**
 * 单个动作执行器
 */
export function executeAction(
  action: WidgetAction,
  sourceWidget: Widget,
  packet?: EventPacket,
): void {
  const store = useRuntimeStore.getState();

  // 解析目标组件 ID 列表：支持单个组件 ID 或 g- 前缀编组 ID
  const allWidgets = useEditorStore.getState().widgets;
  const targetId = action.targetWidgetId;
  let targetIds: string[] = [];
  if (targetId) {
    const isGroup = targetId.startsWith('g-') || allWidgets.some((w) => w.option?.groupId === targetId);
    if (isGroup) {
      targetIds = allWidgets.filter((w) => w.option?.groupId === targetId).map((w) => w.id);
    } else {
      targetIds = [targetId];
    }
  }

  switch (action.type) {
    case 'show':
      targetIds.forEach((id) => store.showWidget(id));
      break;
    case 'hide':
      targetIds.forEach((id) => store.hideWidget(id));
      break;
    case 'toggle':
      targetIds.forEach((id) => store.toggleWidget(id));
      break;
    case 'refresh':
      targetIds.forEach((id) => store.refreshWidget(id));
      break;
    case 'openUrl':
      if (action.url) {
        window.open(action.url, action.targetWindow || '_blank');
      }
      break;
    case 'toast':
      if (action.message) {
        store.addToast(action.message, action.toastType || 'info');
      }
      break;
    case 'httpRequest':
      if (action.url) {
        const method = action.httpMethod || 'GET';
        const fetchOpts: RequestInit = {
          method,
          headers: { 'Content-Type': 'application/json' },
        };
        if (method !== 'GET' && action.httpBody) {
          fetchOpts.body = action.httpBody;
        }
        fetch(action.url, fetchOpts)
          .then((res) => {
            if (res.ok) {
              if (action.message) store.addToast(action.message, action.toastType || 'success');
              if (action.targetWidgetId) store.refreshWidget(action.targetWidgetId);
            } else {
              store.addToast(`请求失败: HTTP ${res.status}`, 'error');
            }
          })
          .catch((err) => {
            store.addToast(`请求异常: ${err instanceof Error ? err.message : String(err)}`, 'error');
          });
      }
      break;
    case 'customScript':
      if (action.script && action.script.trim()) {
        try {
          const ctx = {
            widget: sourceWidget,
            packet,
            show: (id: string) => store.showWidget(id),
            hide: (id: string) => store.hideWidget(id),
            toggle: (id: string) => store.toggleWidget(id),
            refresh: (id: string) => store.refreshWidget(id),
            toast: (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => store.addToast(msg, type),
            openUrl: (url: string, win?: '_blank' | '_self') => window.open(url, win || '_blank'),
            state: store,
          };
          const fn = new Function('ctx', `"use strict";\n${action.script}`);
          fn(ctx);
        } catch (err) {
          console.error('[BI Custom Script Error]', err);
          store.addToast(`脚本执行错误: ${err instanceof Error ? err.message : String(err)}`, 'error');
        }
      }
      break;
  }
}

/**
 * 触发组件事件（统一广播至事件管线并执行自身绑定的动作）
 */
export function dispatchWidgetEvent(
  widget: Widget,
  eventType: WidgetEventType,
  payload?: any,
): void {
  // 1. 组装标准化事件数据包
  const packet: EventPacket = {
    id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    sourceWidgetId: widget.id,
    sourceWidgetName: widget.name || widget.type,
    sourceWidgetType: widget.type,
    eventType,
    payload,
  };

  // 2. 投递到全局运行时事件流（供监视器消费）
  useRuntimeStore.getState().addEventPacket(packet);

  // 3. 事件管线路由调度（查找大屏中的 event-pipeline 非可视组件）
  try {
    const allWidgets = useEditorStore.getState().widgets;
    const pipelineWidgets = allWidgets.filter((w) => w.type === 'event-pipeline');

    for (const pw of pipelineWidgets) {
      const pipelineOpt = pw.option?.pipeline as Partial<EventPipelineOption> | undefined;
      if (pipelineOpt?.enabled === false) continue;

      const rules: PipelineRule[] = pipelineOpt?.rules ?? [];
      for (const rule of rules) {
        if (rule.enabled === false) continue;

        // 来源组件过滤：'*' 或包含当前组件 ID
        const matchSource =
          !rule.sourceWidgetIds ||
          rule.sourceWidgetIds.length === 0 ||
          rule.sourceWidgetIds.includes('*') ||
          rule.sourceWidgetIds.includes(widget.id);

        if (!matchSource) continue;

        // 事件类型过滤：'*' 或包含当前事件类型
        const matchEvent =
          !rule.eventTypes ||
          rule.eventTypes.length === 0 ||
          rule.eventTypes.includes('*') ||
          rule.eventTypes.includes(eventType);

        if (!matchEvent) continue;

        // 条件脚本过滤
        if (rule.conditionScript && rule.conditionScript.trim()) {
          try {
            const checkFn = new Function('packet', 'widget', `"use strict"; return (${rule.conditionScript});`);
            const pass = Boolean(checkFn(packet, widget));
            if (!pass) continue;
          } catch (err) {
            console.error('[Event Pipeline Condition Error]', err);
            continue;
          }
        }

        // 命中规则，执行动作流水线
        if (rule.actions && rule.actions.length > 0) {
          for (const action of rule.actions) {
            executeAction(action, widget, packet);
          }
        }
      }
    }
  } catch (err) {
    console.error('[Event Pipeline Dispatch Error]', err);
  }

  // 4. 执行组件自身绑定的事件动作
  const events = widget.option?.events;
  if (!events || events.length === 0) return;

  const binding = events.find((e) => e.event === eventType);
  if (!binding || !binding.actions || binding.actions.length === 0) return;

  for (const action of binding.actions) {
    executeAction(action, widget, packet);
  }
}

/**
 * Hook：获取组件在运行时的计算可见性
 */
export function useWidgetVisibility(widget: Widget): boolean {
  const override = useRuntimeStore((s) => s.visibilityMap[widget.id]);
  if (typeof override === 'boolean') return override;
  return widget.option?.visible !== false;
}

/**
 * Hook：监听组件的刷新信号
 */
export function useWidgetRefreshSignal(widgetId: string): number {
  return useRuntimeStore((s) => s.refreshCounters[widgetId] ?? 0);
}
