/**
 * 取数请求缓存（DOC-03 §7.2 R4）：同一 datasetId + params 只发一次请求，
 * 多个组件共享同一份结果。外部存储 + useSyncExternalStore 消费。
 */
import { batchQueryDatasets, batchQueryPublishDatasets, queryDataset } from '@/api/dataset';
import { isBatchError, type QueryResult } from '@/types/dataset';

export type QueryEntry =
  | { status: 'idle' }
  | { status: 'loading'; result?: QueryResult }
  | { status: 'ok'; result: QueryResult; fetchedAt: number }
  | { status: 'error'; message: string; result?: QueryResult };

/**
 * 稳定引用：useSyncExternalStore 的 getSnapshot 必须返回同一引用，
 * 否则 React 认为快照持续变化 → 无限重渲染（本项目此前已踩过的坑）。
 */
export const IDLE_ENTRY: QueryEntry = { status: 'idle' };

/** 稳定序列化：键排序后 JSON，保证同参数不同书写顺序命中同一键 */
export function datasetKey(datasetId: number, params?: Record<string, string>): string {
  const sorted = Object.entries(params ?? {})
    .filter(([, v]) => v !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  return `${datasetId}?${JSON.stringify(Object.fromEntries(sorted))}`;
}

interface PendingQuery {
  datasetId: number;
  params?: Record<string, string>;
  /**
   * 入队时的投放通道快照（null = 登录态链路）。
   * 刻意在入队时固化：flush 是宏任务，若在 flush 时才读模块级 publishChannel，
   * 投放页卸载清空通道后残留的批次会打到登录态端点（401 → 清登录态并跳登录），
   * 反向也会让设计器的请求被误加投放令牌。
   */
  channel?: PublishChannel | null;
}

/** 连续失败退避：第 n 次失败后等待 min(1s·2^(n-1), 30s) 才允许再次请求（导出便于单测） */
export function nextBackoffMs(consecutiveFails: number): number {
  return Math.min(1000 * 2 ** Math.max(0, consecutiveFails - 1), 30_000);
}

/** 免登录投放通道上下文（DOC-04 §3.19 #100）：仅投放页挂载期间非空 */
export interface PublishChannel {
  /** 大屏 code 或数字 id，与路由 `/screen/:id/view` 的 :id 一致 */
  code: string;
  /** 投放令牌 */
  token: string;
}

/**
 * 模块级投放上下文：同一时刻只会有一个投放页（电视墙 / 外部分发链接各占一个标签页），
 * 故刻意不进缓存 key —— 换 channel 时缓存 key 表达式不变，组件无需感知。
 */
let publishChannel: PublishChannel | null = null;

/** 投放页挂载时设置、卸载时置 null；设计器与预览链路不受影响 */
export function setPublishChannel(next: PublishChannel | null): void {
  const changed =
    (publishChannel?.code ?? '') !== (next?.code ?? '') ||
    (publishChannel?.token ?? '') !== (next?.token ?? '');
  publishChannel = next;
  // 换通道（含投放 ↔ 登录态）必须丢弃缓存：同一 datasetId+params 的结果在两条通道下
  // 可能来自不同的数据面，串用会把上一屏的数据喂给当前屏。
  if (changed) queryCache.clear();
}

/**
 * 投放通道取数失败的轻量错误：带业务码（如 B0542）与可直接展示的 message。
 * 刻意不复用 api/http 的 ApiError —— 本模块处于 utils 层且被 node 环境的单测直接引入，
 * 引入 http 会把 chestnut（含 CJS 依赖）整条链路拖进测试环境。
 */
export class PublishQueryError extends Error {
  /** 投放端点返回的业务码；响应缺项等非业务失败时为空串 */
  readonly code: string;

  constructor(message: string, code = '') {
    super(message);
    this.name = 'PublishQueryError';
    this.code = code;
  }
}

/**
 * 单条取数出口（非可视 dataset 组件的运行态取数用它，见 widgets/impl/dataset）。
 * 投放通道只提供批量端点（§3.19 #100），故上下文存在时以单元素批量取该 key 的结果；
 * 无上下文时与 #39 单查行为完全一致，设计器 / 预览链路不受影响。
 */
export async function queryDatasetResult(
  datasetId: number,
  params?: Record<string, string>,
): Promise<QueryResult> {
  const channel = publishChannel;
  if (!channel) return queryDataset(datasetId, { params: params ?? {} });

  const key = datasetKey(datasetId, params);
  const resp = await batchQueryPublishDatasets(channel.code, {
    token: channel.token,
    queries: [{ key, datasetId, params: params ?? {} }],
  });
  const item = resp.results[key];
  if (!item) throw new PublishQueryError('投放取数缺少该 key 的结果');
  if (isBatchError(item)) throw new PublishQueryError(item.error.message, item.error.code);
  return item;
}

/** 每 key 的重试状态：断服时按指数退避封顶 30s，避免请求风暴；成功后清零 */
interface RetryState {
  fails: number;
  nextRetryAt: number;
}

class QueryCache {
  private entries = new Map<string, QueryEntry>();
  private listeners = new Set<() => void>();
  private pending = new Map<string, PendingQuery>();
  private flushScheduled = false;
  private retries = new Map<string, RetryState>();

  get(key: string): QueryEntry {
    return this.entries.get(key) ?? IDLE_ENTRY;
  }

  /**
   * 清空全部结果、失败退避与待发批次。
   * 换投放通道（含投放 ↔ 登录态）时必须调用：同一 datasetId+params 在两条通道下
   * 可能来自不同数据面，串用会把上一屏的结果喂给当前屏。
   */
  clear(): void {
    this.entries.clear();
    this.retries.clear();
    this.pending.clear();
    this.notify();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  /** 登记一次取数需求；相同 key 只保留一份，微任务内合并成一次批量请求 */
  request(datasetId: number, params?: Record<string, string>): string {
    const key = datasetKey(datasetId, params);
    const existing = this.entries.get(key);
    if (existing && existing.status !== 'error') return key;
    // 退避窗口内不重试：断服后组件重挂载/重渲染不会形成请求风暴
    const retry = this.retries.get(key);
    if (retry && Date.now() < retry.nextRetryAt) return key;
    if (!existing) {
      this.entries.set(key, { status: 'loading' });
    } else {
      // 错误后重试，保留旧 result（若有）
      this.entries.set(key, { status: 'loading', result: existing.result });
    }
    this.pending.set(key, { datasetId, params, channel: publishChannel });
    this.scheduleFlush();
    this.notify();
    return key;
  }

  /**
   * 强制刷新：SWR 保留现有结果在后台静默重新拉取（轮询与手动刷新共用）。
   * 错误条目在退避到期后也参与刷新——服务恢复时轮询自动接上，无需手动干预。
   */
  refresh(keys: string[]): void {
    const now = Date.now();
    for (const key of keys) {
      const entry = this.entries.get(key);
      if (entry && entry.status === 'ok') {
        this.requeue(key);
      } else if (entry && entry.status === 'error') {
        const retry = this.retries.get(key);
        if (!retry || now >= retry.nextRetryAt) this.requeue(key);
      }
    }
    if (this.pending.size > 0) {
      this.scheduleFlush();
      this.notify();
    }
  }

  /** 按 key 解析取数入参并入队，状态置 loading 但保留已有 result（防闪烁） */
  private requeue(key: string): void {
    const entry = this.entries.get(key);
    const [datasetIdPart] = key.split('?');
    this.entries.set(key, {
      status: 'loading',
      ...(entry && 'result' in entry && entry.result ? { result: entry.result } : {}),
    });
    this.pending.set(key, {
      datasetId: Number(datasetIdPart),
      params: JSON.parse(key.slice(key.indexOf('?') + 1)) as Record<string, string>,
      channel: publishChannel,
    });
  }

  /** 失败登记：连续失败计数 + 指数退避时间戳 */
  private markFailed(key: string): void {
    const retry = this.retries.get(key) ?? { fails: 0, nextRetryAt: 0 };
    retry.fails += 1;
    retry.nextRetryAt = Date.now() + nextBackoffMs(retry.fails);
    this.retries.set(key, retry);
  }

  private scheduleFlush(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    // 宏任务去抖：同一帧内多个组件的 request 合并为一次批量
    setTimeout(() => void this.flush(), 0);
  }

  private async flush(): Promise<void> {
    this.flushScheduled = false;
    const batch = [...this.pending.entries()];
    this.pending.clear();
    if (batch.length === 0) return;

    // 按「入队时的通道快照」分组发送：同一帧内投放页与设计器可能各入队一批，
    // 混用凭据会让登录态请求带上投放令牌（或反之），必须分开。
    const groups = new Map<string, { channel: PublishChannel | null; items: [string, PendingQuery][] }>();
    for (const [key, q] of batch) {
      const channel = q.channel ?? null;
      const gid = channel ? `${channel.code}\u0000${channel.token}` : '';
      const group = groups.get(gid) ?? { channel, items: [] };
      group.items.push([key, q]);
      groups.set(gid, group);
    }

    for (const { channel, items } of groups.values()) {
      try {
        const queries = items.map(([key, q]) => ({ key, datasetId: q.datasetId, params: q.params ?? {} }));
        // 投放通道（§3.19）：改走免登录端点，令牌作为顶层字段下发；
        // 缓存 key 与依赖链路完全不变，设计器 / 预览不受影响。
        const resp = channel
          ? await batchQueryPublishDatasets(channel.code, { token: channel.token, queries })
          : await batchQueryDatasets({ queries });
        for (const [key] of items) {
          const prevEntry = this.entries.get(key);
          const prevResult = prevEntry && 'result' in prevEntry ? prevEntry.result : undefined;
          const result = resp.results[key];
          if (!result) {
            this.entries.set(key, { status: 'error', message: '批量取数缺少该 key 的结果', result: prevResult });
            this.markFailed(key);
          } else if ('error' in result) {
            this.entries.set(key, { status: 'error', message: result.error.message, result: prevResult });
            this.markFailed(key);
          } else {
            this.entries.set(key, { status: 'ok', result, fetchedAt: Date.now() });
            this.retries.delete(key);
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '批量取数失败';
        for (const [key] of items) {
          const prevEntry = this.entries.get(key);
          const prevResult = prevEntry && 'result' in prevEntry ? prevEntry.result : undefined;
          this.entries.set(key, { status: 'error', message, result: prevResult });
          this.markFailed(key);
        }
      }
    }
    this.notify();
  }
}

/** 全局唯一取数缓存实例（设计器、预览、投放共用） */
export const queryCache = new QueryCache();
