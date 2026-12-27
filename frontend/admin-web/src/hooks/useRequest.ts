/**
 * 极简数据请求 Hook
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/core/http';

export interface UseRequestResult<T, P extends unknown[]> {
  data: T | null;
  loading: boolean;
  error: ApiError | null;
  run: (...args: P) => Promise<T | null>;
  refresh: () => Promise<T | null>;
  reset: () => void;
}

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
      if (mounted.current && current === seq.current) setData(result);
      return result;
    } catch (err) {
      const apiError =
        err instanceof ApiError ? err : new ApiError('UNKNOWN', (err as Error)?.message ?? '未知错误', 0);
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
    seq.current += 1;
    setData(null);
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (options.immediate) {
      void run(...([] as unknown as P));
    }
  }, [options.immediate, run]);

  return { data, loading, error, run, refresh, reset };
}
