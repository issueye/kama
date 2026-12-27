/** request-cache 退避与自愈单测（M27：断服防请求风暴，服务恢复自动接上）+ 投放通道分流 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryResult } from '@/types/dataset';
import { batchQueryDatasets, batchQueryPublishDatasets, queryDataset } from '@/api/dataset';
import { datasetKey, nextBackoffMs, queryCache, queryDatasetResult, setPublishChannel } from './request-cache';

vi.mock('@/api/dataset', () => ({
  batchQueryDatasets: vi.fn(),
  batchQueryPublishDatasets: vi.fn(),
  queryDataset: vi.fn(),
}));

const mockedBatch = vi.mocked(batchQueryDatasets);
const mockedPublishBatch = vi.mocked(batchQueryPublishDatasets);
const mockedSingle = vi.mocked(queryDataset);

const KEY = datasetKey(1, {});
const RESULT: QueryResult = {
  datasetId: 1,
  columns: [{ name: 'v', label: '', dataType: 'NUMBER' }],
  rows: [{ v: 1 }],
  total: 1,
  truncated: false,
  elapsedMs: 1,
  refreshedAt: '2026-01-01T00:00:00Z',
  fromCache: false,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  queryCache.clear();
  setPublishChannel(null);
  mockedBatch.mockReset();
  mockedPublishBatch.mockReset();
  mockedSingle.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

const settle = (): Promise<void> => vi.advanceTimersByTimeAsync(0).then(() => undefined);

describe('nextBackoffMs', () => {
  it('指数退避 1s 起步、30s 封顶', () => {
    expect(nextBackoffMs(1)).toBe(1000);
    expect(nextBackoffMs(2)).toBe(2000);
    expect(nextBackoffMs(3)).toBe(4000);
    expect(nextBackoffMs(10)).toBe(30_000);
  });
});

describe('QueryCache 断服退避', () => {
  it('失败进入退避窗口：request / refresh 都不再发请求', async () => {
    mockedBatch.mockRejectedValueOnce(new Error('down'));
    queryCache.request(1, {});
    await settle();
    expect(queryCache.get(KEY).status).toBe('error');
    expect(mockedBatch).toHaveBeenCalledTimes(1);

    // 窗口内（首次失败退避 1s）：重挂载 request 与轮询 refresh 都被抑制
    queryCache.request(1, {});
    queryCache.refresh([KEY]);
    await settle();
    expect(mockedBatch).toHaveBeenCalledTimes(1);
    expect(queryCache.get(KEY).status).toBe('error');
  });

  it('退避到期后 refresh 自愈重试，成功后重置退避', async () => {
    mockedBatch.mockRejectedValueOnce(new Error('down'));
    queryCache.request(1, {});
    await settle();

    mockedBatch.mockResolvedValueOnce({ results: { [KEY]: RESULT } });
    await vi.advanceTimersByTimeAsync(1000); // 越过 1s 退避
    queryCache.refresh([KEY]);
    await settle();
    expect(mockedBatch).toHaveBeenCalledTimes(2);
    expect(queryCache.get(KEY).status).toBe('ok');

    // 成功后计数清零：下一次 refresh 立即重拉（正常 SWR 轮询语义）
    mockedBatch.mockResolvedValueOnce({ results: { [KEY]: RESULT } });
    queryCache.refresh([KEY]);
    await settle();
    expect(mockedBatch).toHaveBeenCalledTimes(3);
  });

  it('连续失败退避逐次翻倍', async () => {
    mockedBatch.mockRejectedValue(new Error('down'));
    queryCache.request(1, {});
    await settle(); // fails=1，退避至 +1s

    await vi.advanceTimersByTimeAsync(1000);
    queryCache.refresh([KEY]);
    await settle(); // fails=2，退避至 +2s
    expect(mockedBatch).toHaveBeenCalledTimes(2);

    // 1s 后仍在 2s 窗口内 → 不请求
    await vi.advanceTimersByTimeAsync(1000);
    queryCache.refresh([KEY]);
    await settle();
    expect(mockedBatch).toHaveBeenCalledTimes(2);

    // 越过 2s 窗口 → 第 3 次请求
    await vi.advanceTimersByTimeAsync(1100);
    queryCache.refresh([KEY]);
    await settle();
    expect(mockedBatch).toHaveBeenCalledTimes(3);
  });

  it('业务错误（批量响应内单 key error）同样计入退避', async () => {
    mockedBatch.mockResolvedValueOnce({
      results: { [KEY]: { error: { code: 'B0512', message: '缺少必填参数' } } },
    } as never);
    queryCache.request(1, {});
    await settle();
    expect(queryCache.get(KEY).status).toBe('error');

    queryCache.refresh([KEY]);
    await settle();
    expect(mockedBatch).toHaveBeenCalledTimes(1); // 1s 退避窗口内被抑制
  });
});

describe('QueryCache 投放通道分流（DOC-04 §3.19 #100）', () => {
  it('设置投放上下文后走免登录端点并携带顶层 token，清空后回到登录链路', async () => {
    mockedPublishBatch.mockResolvedValueOnce({ results: { [KEY]: RESULT } });
    setPublishChannel({ code: 'scr_1', token: 'tok-abc' });
    queryCache.request(1, {});
    await settle();

    expect(mockedPublishBatch).toHaveBeenCalledWith('scr_1', {
      token: 'tok-abc',
      queries: [{ key: KEY, datasetId: 1, params: {} }],
    });
    expect(mockedBatch).not.toHaveBeenCalled();
    expect(queryCache.get(KEY).status).toBe('ok');

    // 退出投放页：清空上下文后同 key 重拉必须回到登录链路
    setPublishChannel(null);
    queryCache.clear();
    mockedBatch.mockResolvedValueOnce({ results: { [KEY]: RESULT } });
    queryCache.request(1, {});
    await settle();
    expect(mockedBatch).toHaveBeenCalledTimes(1);
    expect(mockedPublishBatch).toHaveBeenCalledTimes(1);
  });

  it('投放端点失败同样进入退避（不因通道不同而改变自愈语义）', async () => {
    mockedPublishBatch.mockRejectedValueOnce(new Error('forbidden'));
    setPublishChannel({ code: '2', token: 'tok-abc' });
    queryCache.request(1, {});
    await settle();

    expect(queryCache.get(KEY).status).toBe('error');
    queryCache.refresh([KEY]);
    await settle();
    expect(mockedPublishBatch).toHaveBeenCalledTimes(1); // 1s 退避窗口内被抑制
  });
});

describe('queryDatasetResult（非可视 dataset 组件单条取数）', () => {
  it('有投放上下文时走投放批量端点取单键结果，无上下文时回落到 #39 单查', async () => {
    setPublishChannel({ code: 'scr_9', token: 'tok-9' });
    mockedPublishBatch.mockResolvedValueOnce({ results: { [KEY]: RESULT } });

    await expect(queryDatasetResult(1, {})).resolves.toEqual(RESULT);
    expect(mockedPublishBatch).toHaveBeenCalledWith('scr_9', {
      token: 'tok-9',
      queries: [{ key: KEY, datasetId: 1, params: {} }],
    });
    expect(mockedSingle).not.toHaveBeenCalled();

    setPublishChannel(null);
    mockedSingle.mockResolvedValueOnce(RESULT);
    await expect(queryDatasetResult(1, {})).resolves.toEqual(RESULT);
    expect(mockedSingle).toHaveBeenCalledWith(1, { params: {} });
  });

  it('逐项错误还原为带业务码的 PublishQueryError（B0542 越界数据集）', async () => {
    setPublishChannel({ code: 'scr_9', token: 'tok-9' });
    mockedPublishBatch.mockResolvedValueOnce({
      results: { [KEY]: { error: { code: 'B0542', message: '请求的数据集未被该大屏引用' } } },
    });

    await expect(queryDatasetResult(1, {})).rejects.toMatchObject({
      name: 'PublishQueryError',
      code: 'B0542',
      message: '请求的数据集未被该大屏引用',
    });
  });
});
