import { describe, expect, it } from 'vitest';
import { RefreshQueue } from './refresh_queue';

describe('RefreshQueue', () => {
  it('并发请求共享一次刷新结果', async () => {
    const q = new RefreshQueue();
    q.setRefreshing(true);
    const a = q.enqueue();
    const b = q.enqueue();
    q.process(null, 'new-token');
    await expect(a).resolves.toBe('new-token');
    await expect(b).resolves.toBe('new-token');
    expect(q.refreshing).toBe(false);
  });
  it('刷新失败全部拒绝并进入冷却', async () => {
    const q = new RefreshQueue();
    const a = q.enqueue();
    const err = new Error('refresh failed');
    q.process(err, null);
    await expect(a).rejects.toBe(err);
    q.recordFailure();
    expect(q.isCoolingDown()).toBe(true);
    q.resetFailure();
    expect(q.isCoolingDown()).toBe(false);
  });
});
