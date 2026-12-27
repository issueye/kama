import { useEffect, useState } from 'react';

/** 防抖值：搜索框输入停顿 delay 毫秒后才回流，默认 300ms */
export function useDebounce<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
