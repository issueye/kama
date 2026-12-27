/**
 * ECharts option 结构等价判定（M36）：
 * 6 个图表组件的 option 都在 Render 体内即时构建，且构建位置在 loading/empty 早退之后，
 * 无法就地 useMemo（早退会让 hook 调用顺序在两次渲染间不一致）。
 * 因此把「是否值得下发 setOption」的判断收敛到 EChart 一处：
 * option 结构未变即跳过，避免一次无关改动让整屏 ECharts 实例逐个重绘。
 *
 * 函数按引用比较（formatter 等回调换新引用即视为已变，宁可多刷不可漏刷）；
 * 超过深度上限时保守判定为「已变」。
 */

const MAX_DEPTH = 12;

export function isSameOption(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (depth >= MAX_DEPTH) return false;
  if (typeof a !== typeof b) return false;
  // 函数、null 与非对象在 Object.is 未命中时即视为不同
  if (a === null || b === null || typeof a !== 'object') return false;

  const arrA = Array.isArray(a);
  if (arrA !== Array.isArray(b)) return false;
  if (arrA) {
    const listA = a as unknown[];
    const listB = b as unknown[];
    if (listA.length !== listB.length) return false;
    for (let i = 0; i < listA.length; i += 1) {
      if (!isSameOption(listA[i], listB[i], depth + 1)) return false;
    }
    return true;
  }

  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
    if (!isSameOption(objA[key], objB[key], depth + 1)) return false;
  }
  return true;
}
