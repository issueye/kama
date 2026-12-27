/**
 * 列表页筛选 / 分页 ↔ URL query 的纯函数层（DOC-05 §9.18「不做页面缓存」的降级方案）。
 *
 * 为什么要有这层：bi 管理端切页签 = 重新挂载页面（不做 keep-alive），列表页的筛选与页码
 * 原先只活在组件 state 里，切走再切回就全没了。把「已提交的筛选 + 分页」放进 URL query，
 * 切回来即恢复，且刷新、分享链接也成立。
 *
 * 设计约定（三条判断题，写在代码里避免以后反复讨论）：
 * 1. **只收「已提交」的值**：搜索框里正在敲的草稿**不进 URL**（否则每敲一个字就改地址、
 *    还会连带触发取数）。页面继续用本地 state 存草稿，点「搜索」时才写 URL。
 * 2. **只管理自己声明的键**：`defaults` 的键由本层读写，其余 query 参数（如投放令牌 `token`）
 *    原样保留、次序不动。
 * 3. **默认值不落 URL**：等于默认值的键直接从 URL 删掉，链接保持干净可读；URL 被手改出
 *    非法值时按默认值类型回读并回落（不信任输入）。
 *
 * 逻辑抽成纯函数（入参出参都是字符串 / 普通对象，不碰 React），可直接在 node 环境下单测；
 * React 侧只留 `useListQuery` 这层薄桥接。
 */

/** URL query 能承载的原始值类型（`undefined` = 不设置该参数） */
export type ListQueryPrimitive = string | number | boolean | undefined;

type PrimitiveRecord = Record<string, ListQueryPrimitive>;

/** 去掉前导 `?`，空串直接返回空串 */
function normalizeSearch(search: string): string {
  if (!search) return '';
  return search.startsWith('?') ? search.slice(1) : search;
}

/** 按默认值的类型回读 URL 里的字符串；空值与非法值一律回落默认值 */
function coerce(raw: string, fallback: ListQueryPrimitive): ListQueryPrimitive {
  // `?page=` 这种空值一律当「没设置」：否则 Number('') === 0 会被当成合法页码
  if (raw === '') return fallback;
  switch (typeof fallback) {
    case 'number': {
      const n = Number(raw);
      return Number.isFinite(n) ? n : fallback;
    }
    case 'boolean':
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      return fallback;
    case 'undefined':
      return raw;
    default:
      return raw;
  }
}

/** 「没有信息量」的值不写进 URL：等于默认值、空串、undefined / null 都算 */
function isDefaultValue(value: ListQueryPrimitive, fallback: ListQueryPrimitive): boolean {
  if (value === undefined || value === null || value === '') return true;
  return value === fallback;
}
/**
 * 从 URL query 解析列表页状态：缺失的键取默认值，类型按默认值推。
 * 返回**新对象**（不与 `defaults` 共享引用），调用方可以安全地只读使用。
 */
export function parseListQuery<T extends object>(defaults: T, search: string): T {
  const params = new URLSearchParams(normalizeSearch(search));
  const fallbacks = defaults as unknown as PrimitiveRecord;
  const out: PrimitiveRecord = {};
  for (const [key, fallback] of Object.entries(fallbacks)) {
    const raw = params.get(key);
    out[key] = raw === null ? fallback : coerce(raw, fallback);
  }
  return out as T;
}

/**
 * 在现有 query 上打补丁，返回**新的 query 字符串**（不带前导 `?`）。
 * - `patch` 里显式写 `undefined` / 空串 = 清掉该筛选；
 * - 非本层声明的参数原样保留（顺序按原 URL）。
 */
export function applyListQuery<T extends object>(defaults: T, search: string, patch: Partial<T>): string {
  const fallbacks = defaults as unknown as PrimitiveRecord;
  const current = parseListQuery(defaults, search) as unknown as PrimitiveRecord;
  const next: PrimitiveRecord = { ...current, ...(patch as unknown as PrimitiveRecord) };
  const params = new URLSearchParams(normalizeSearch(search));
  for (const key of Object.keys(fallbacks)) {
    const value = next[key];
    if (isDefaultValue(value, fallbacks[key])) params.delete(key);
    else params.set(key, String(value));
  }
  return params.toString();
}

/** 清空本层管理的全部键 = 回到默认值（非本层参数不受影响） */
export function resetListQuery<T extends object>(defaults: T, search: string): string {
  const params = new URLSearchParams(normalizeSearch(search));
  for (const key of Object.keys(defaults as unknown as PrimitiveRecord)) params.delete(key);
  return params.toString();
}
