/**
 * 双令牌静默并发刷新挂起队列（RefreshQueue）
 *
 * 当 401/令牌过期 时，多个并发请求共享一次 /auth/refresh，其余请求被挂起入队等待。
 * 刷新成功后统一重放；刷新失败清空会话并释放所有等待中的请求。
 */

interface PendingRequest {
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}

export class RefreshQueue {
  private isRefreshing = false;
  private queue: PendingRequest[] = [];
  private refreshCooldownMs = 10_000;
  private lastFailedAt = 0;

  get refreshing(): boolean {
    return this.isRefreshing;
  }

  setRefreshing(state: boolean): void {
    this.isRefreshing = state;
  }

  isCoolingDown(): boolean {
    return Date.now() - this.lastFailedAt < this.refreshCooldownMs;
  }

  recordFailure(): void {
    this.lastFailedAt = Date.now();
  }

  resetFailure(): void {
    this.lastFailedAt = 0;
  }

  /**
   * 将请求挂起，等待刷新完成时返回新 token
   */
  enqueue(): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      this.queue.push({ resolve, reject });
    });
  }

  /**
   * 刷新完成（成功或失败）：批量唤醒挂起的并发请求
   */
  process(error: unknown, token: string | null): void {
    const list = [...this.queue];
    this.queue = [];
    this.isRefreshing = false;

    for (const item of list) {
      if (token) {
        item.resolve(token);
      } else {
        item.reject(error);
      }
    }
  }
}

export const refreshQueue = new RefreshQueue();
