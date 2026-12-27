import { useRef, type RefObject } from 'react';

/**
 * 永远返回最新值的 ref（回调里读状态而又不想把依赖加进 useEffect 数组时使用）。
 * 注意：ref.current 不参与渲染，不要用它驱动 UI。
 */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef<T>(value);
  ref.current = value;
  return ref;
}
