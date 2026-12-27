/**
 * 组件数据绑定（DOC-03 §7.2）：声明式地把组件列表接入取数缓存，
 * 并按全局最小公约间隔驱动轮询（页面隐藏时暂停，恢复可见立即刷一次）。
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { QueryResult } from '@/types/dataset';
import type { Widget } from '@/types/widget';
import { queryCache, type QueryEntry } from '@/utils/request-cache';
import { useRuntimeStore } from './useWidgetEvents';

/** 提取组件列表涉及的全部缓存 key（kind=dataset 且未隐藏才参与），并登记取数需求 */
export function collectDataKeys(widgets: Widget[]): string[] {
  const keys: string[] = [];
  for (const widget of widgets) {
    if (widget.hidden || widget.dataConfig.kind !== 'dataset' || !widget.dataConfig.datasetId) continue;
    keys.push(queryCache.request(widget.dataConfig.datasetId, widget.dataConfig.params));
  }
  return keys;
}

/** 订阅单个 key 的取数状态 */
export function useQueryEntry(key: string | null): QueryEntry {
  return useSyncExternalStore(queryCache.subscribe, () => queryCache.get(key ?? ''));
}

const stableParams = (widget: Widget): string =>
  widget.dataConfig.kind === 'dataset' ? JSON.stringify(widget.dataConfig.params ?? {}) : '';

/** 组件级：解析单个组件的数据缓存 key（kind=dataset 才有） */
export function useWidgetEntry(widget: Widget): { entry: QueryEntry; key: string | null } {
  const kind = widget.dataConfig.kind;
  const datasetId = kind === 'dataset' ? (widget.dataConfig.datasetId ?? 0) : 0;
  const datasetWidgetId = kind === 'dataset' ? widget.dataConfig.datasetWidgetId : undefined;
  const paramsKey = stableParams(widget);

  // 1. 若绑定了大屏数据集非可视组件，直接从运行时数据池响应式消费
  const datasetPoolEntry = useRuntimeStore((s) => (datasetWidgetId ? s.datasetPool[datasetWidgetId] : undefined));

  const key = useMemo(() => {
    if (kind !== 'dataset' || datasetWidgetId || !datasetId) return null;
    return queryCache.request(datasetId, JSON.parse(paramsKey) as Record<string, string>);
  }, [kind, datasetId, datasetWidgetId, paramsKey]);

  // 监听 Delphi 联动事件系统的刷新信号
  const refreshSignal = useRuntimeStore((s) => s.refreshCounters[widget.id] ?? 0);
  useEffect(() => {
    if (refreshSignal > 0 && key) {
      queryCache.refresh([key]);
    }
  }, [refreshSignal, key]);

  const defaultEntry = useQueryEntry(key);

  if (datasetWidgetId) {
    if (!datasetPoolEntry) {
      return { entry: { status: 'loading' }, key: null };
    }
    if (datasetPoolEntry.error) {
      return {
        entry: {
          status: 'error',
          message: datasetPoolEntry.error,
          result: datasetPoolEntry.result,
        },
        key: null,
      };
    }
    if (datasetPoolEntry.result) {
      return {
        entry: {
          status: datasetPoolEntry.loading ? 'loading' : 'ok',
          result: datasetPoolEntry.result,
          fetchedAt: datasetPoolEntry.updatedAt ?? Date.now(),
        },
        key: null,
      };
    }
    return { entry: { status: 'loading' }, key: null };
  }

  // 直接绑定平台数据集时，初次渲染尚未返回时判定为 loading
  if (datasetId > 0 && defaultEntry.status === 'idle') {
    return { entry: { status: 'loading' }, key };
  }

  return { entry: defaultEntry, key };
}

/**
 * 屏级轮询：取组件级间隔与屏默认间隔的最小正值（DOC-03 §7.2）。
 * document.hidden 时暂停；visibilitychange 恢复时立即刷新一次。
 * 组件级单组件轮询按需复用 startPollingTicker。
 */
export function useScreenPolling(widgets: Widget[], screenInterval: number): void {
  const widgetsKey = useMemo(
    () =>
      widgets
        .map((w) => (w.dataConfig.kind === 'dataset' ? `${w.id}:${JSON.stringify(w.dataConfig.params ?? {})}:${w.dataConfig.refreshInterval ?? 0}` : ''))
        .join('|'),
    [widgets],
  );
  const minInterval = useMemo(() => {
    let min = screenInterval > 0 ? screenInterval : Infinity;
    for (const widget of widgets) {
      if (widget.hidden || widget.dataConfig.kind !== 'dataset') continue;
      const it = widget.dataConfig.refreshInterval ?? 0;
      if (it > 0) min = Math.min(min, it);
    }
    return min === Infinity ? 0 : min;
    // widgetsKey 是 widgets 的稳定摘要，避免每次渲染重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetsKey, screenInterval]);

  useEffect(() => {
    if (minInterval <= 0) return;
    const keys = collectDataKeys(widgets);
    if (keys.length === 0) return;
    return startPollingTicker(keys, minInterval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgetsKey, minInterval]);
}

/** 轮询 tick：隐藏暂停 + 恢复立即刷，供屏级与组件级共用 */
function startPollingTicker(keys: string[], intervalSec: number): () => void {
  const timer = window.setInterval(() => {
    if (document.hidden) return;
    queryCache.refresh(keys);
  }, intervalSec * 1000);
  const onVisible = (): void => {
    if (!document.hidden) queryCache.refresh(keys);
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

/** 便捷读取：entry → QueryResult | null + loading (初次无数据) + isRevalidating (后台平滑刷新) + error */
export function entryToResult(entry: QueryEntry): {
  result: QueryResult | null;
  loading: boolean;
  isRevalidating: boolean;
  error?: string;
} {
  const result = 'result' in entry && entry.result ? entry.result : null;
  switch (entry.status) {
    case 'ok':
      return { result, loading: false, isRevalidating: false };
    case 'loading':
      // SWR：若已有历史数据 result，则 loading 为 false（不阻断数据渲染与 DOM 挂载），仅标记 isRevalidating
      return { result, loading: !result, isRevalidating: !!result };
    case 'error':
      return { result, loading: false, isRevalidating: false, error: entry.message };
    default:
      return { result: null, loading: false, isRevalidating: false };
  }
}
