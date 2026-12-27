import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@aluka/admin-web';

export interface UseRequestResult<T, P extends unknown[]> {
  /** 最近一次成功的数据；失败或尚未发起时为 null */
  data: T | null;
  loading: boolean;
  /** 最近一次失败的 ApiError（含 code / data，可做表单内联提示） */
  error: ApiError | null;
  /** 手动发起一次请求（如表单提交、翻页），返回结果或抛错 */
  run: (...args: P) => Promise<T | null>;
  /** 用上一次的参数重新请求（错误重试、增删改后刷新列表） */
  refresh: () => Promise<T | null>;
  /** 清空 data 与 error（切换筛选维度时避免残留旧列表） */
  reset: () => void;
}

/**
 * 极简数据请求 hook，供管理页面使用（FR-WEB-03 的加载/错误态基础）。
 *
 * 设计取舍：
 * - 不做缓存、不做依赖追踪（需要自动刷新就自己写 useEffect 调 refresh）；
 * - 组件卸载后不再 setState，竞态由 requestSeq 序号兜住：只有最后一次发起的请求能落库；
 * - 默认 manual：不传 immediate 就不自动请求，避免列表页首屏重复请求。
 */
export function useRequest<T, P extends unknown[] = []>(
  fetcher: (...args: P) => Promise<T>,
  options: { immediate?: boolean } = {},
): UseRequestResult<T, P> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const mounted = useRef(true);
  const seq = useRef(0);
  const lastArgs = useRef<P | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    // StrictMode 双挂载会在模拟卸载时把 mounted 置 false，重挂载必须恢复，否则状态永远写不回
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async (...args: P) => {
    lastArgs.current = args;
    const current = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetcherRef.current(...args);
      // 只有最后一次发起的请求能写回状态，先前的响应直接丢弃
      if (mounted.current && current === seq.current) setData(result);
      return result;
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError('UNKNOWN', (err as Error)?.message ?? '未知错误', 0);
      if (mounted.current && current === seq.current) setError(apiError);
      throw apiError;
    } finally {
      if (mounted.current && current === seq.current) setLoading(false);
    }
  }, []);

  const refresh = useCallback(() => {
    const args = lastArgs.current;
    if (!args) return Promise.resolve(null);
    return run(...args).catch(() => null);
  }, [run]);

  const reset = useCallback(() => {
    seq.current += 1; // 作废在途请求
    setData(null);
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    // 只在挂载时跑一次：immediate 的语义就是「首屏自动请求」，参数由调用方在 fetcher 里闭包提供
    if (options.immediate) void run(...([] as unknown as P));
  }, [options.immediate, run]);

  return { data, loading, error, run, refresh, reset };
}
