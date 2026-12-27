import { useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { applyListQuery, parseListQuery, resetListQuery } from './listQuery';

/**
 * 列表页状态 ↔ URL query 的桥接 hook（逻辑全在 `./listQuery` 的纯函数里）。
 *
 * 用法（页面侧保持原有 `query` 变量名与形状，改动最小）：
 *
 * ```tsx
 * const defaults = { page: 1, pageSize: 20 };            // 模块级常量最省心
 * const [query, patchQuery, resetQuery] = useListQuery(defaults);
 * const [keyword, setKeyword] = useState(query.name ?? '');   // 草稿仍是本地 state
 * // 点「搜索」才写 URL：patchQuery({ page: 1, name: keyword.trim() || undefined })
 * // 翻页：patchQuery({ page, pageSize })
 * // 重置：resetQuery() + 清空草稿
 * ```
 *
 * 两条硬约束：
 * 1. **`query` 的对象引用只在 URL 真的变化时改变**（内部按 query 字符串 memo）。页面普遍写着
 *    `useEffect(() => run(query), [run, query])`，引用不稳定会变成"每渲染一次取一次数"的死循环。
 * 2. **写 URL 一律 `replace`**，不往历史里塞记录：否则筛选一次就多一条历史，返回键会变成
 *    "逐字回退筛选"。
 */
export function useListQuery<T extends object>(
  defaults: T,
): readonly [T, (patch: Partial<T>) => void, () => void] {
  const [searchParams, setSearchParams] = useSearchParams();

  // defaults 通常是字面量（每次渲染都是新对象），只取其中的**值**，不进依赖数组
  const defaultsRef = useRef(defaults);
  defaultsRef.current = defaults;

  const search = searchParams.toString();
  const value = useMemo(() => parseListQuery(defaultsRef.current, search), [search]);

  const patch = useCallback(
    (next: Partial<T>) => {
      setSearchParams((prev) => applyListQuery(defaultsRef.current, prev.toString(), next), { replace: true });
    },
    [setSearchParams],
  );

  const reset = useCallback(() => {
    setSearchParams((prev) => resetListQuery(defaultsRef.current, prev.toString()), { replace: true });
  }, [setSearchParams]);

  return [value, patch, reset] as const;
}
