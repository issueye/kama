/**
 * 页面标签栏（PageTabs）的数据层：本次会话已打开的菜单页面。
 *
 * 收编自 `bi/web/src/store/tabs.ts`，收编时做了三处改造（均为「组件库不替宿主做主」的既有原则）：
 *
 * 1. **零依赖**：不引 zustand（同 `theme.ts`，走 `useSyncExternalStore` + 订阅集合）。
 *    本库的立库前提是运行时仅 `countup.js`，为一份数组状态引入状态库不划算；
 * 2. **不引 react-router**：当前路径（`pathname` / `search`）由宿主传入，跳转经 `onNavigate` 注入
 *    （与 `SideMenu` 的 `linkAs` 同一原则）。因此 `useTabTitle` 需要显式的 pathname 入参；
 * 3. **菜单模型归一化**：宿主的后端菜单树（bi / llm）与前端常量菜单（ls）统一归一到 `PageTabMenu`，
 *    标签文案在宿主渲染时解析后传入 —— 语言切换后宿主重渲染即自动跟随，组件库不感知宿主的 i18n 方案。
 *
 * 设计约束（与 DOC-05 §9.18 逐条一致）：
 * - **不持久化**：刷新后从当前页重新开始——页面状态本来就不保留，持久化标签只会留下"点进去是空壳"的假象；
 * - **存 key、页面自发布标题与最后一次的 query**：key 取 pathname（忽略 query，避免筛选变化就多开标签），
 *   但必须记住每页最后一次的 `?search`——列表页的筛选已经进了 URL，若不记住，
 *   点标签切回来会落到裸路径、筛选与页码全丢；
 * - 纯函数与 store 放在一起，纯函数是 node 单测的覆盖面（本仓库测试环境无 DOM）。
 */
import { useEffect, useSyncExternalStore } from 'react';

/* ============================== 类型 ============================== */

export interface TabEntry {
  /** 标签唯一键，取 location.pathname（忽略 query/hash，避免筛选变化就多开标签） */
  key: string;
  /** 页面自发布标题（详情页用，如「编辑数据集「销售数据」」）；缺省时用命中的菜单名 */
  title?: string;
  /** 该页最后一次出现的查询串（含前导 `?`，无参数时缺省）——切回标签时用它复原筛选 */
  search?: string;
}

/**
 * 标签栏用的菜单节点（宿主归一化后的最小形状）。
 *
 * 只保留标签栏真正需要的三样：路径（匹配与 key）、文案（标签名）、图标标识名。
 * 宿主的菜单树可以多级（bi / llm 的后端菜单树）也可以是扁平数组（ls 的权限推导菜单），
 * `flattenTabMenus` 一律摊平后按最长前缀匹配。
 */
export interface PageTabMenu {
  path: string;
  label: string;
  /** 内置图标标识名（同 Icon 的 ICON_NAMES）；未设置时标签不带图标 */
  icon?: string;
  children?: PageTabMenu[];
}

/** 标签栏渲染项（与 chestnut `TabBarItem` 结构兼容，避免宿主再做一次映射） */
export interface PageTabItem {
  key: string;
  label: string;
  icon?: string;
  closable: boolean;
}

/* ============================== 纯函数 ============================== */

/**
 * 追加或更新标签。
 * key 已存在时：query 未变**返回原数组引用**（避免无谓重渲染），变了只替换该项。
 * `?` 单独一个字符视为"无参数"（有的路由实现会给出 `'?'` 这种空查询串）。
 */
export function upsertTab(tabs: TabEntry[], key: string, search = ''): TabEntry[] {
  const normalized = search === '?' ? '' : search;
  const index = tabs.findIndex((tab) => tab.key === key);
  if (index < 0) return [...tabs, normalized ? { key, search: normalized } : { key }];
  const current = tabs[index];
  if (!current) return tabs; // 兜底：noUncheckedIndexedAccess（index ≥ 0 时必然存在）
  if ((current.search ?? '') === normalized) return tabs;
  const next = [...tabs];
  next[index] = { ...current, search: normalized || undefined };
  return next;
}

/** 移除标签；未命中时返回原数组引用 */
export function removeTab(tabs: TabEntry[], key: string): TabEntry[] {
  const next = tabs.filter((tab) => tab.key !== key);
  return next.length === tabs.length ? tabs : next;
}

/** 更新标签标题（仅当标题真的变化时替换） */
export function retitleTab(tabs: TabEntry[], key: string, title: string): TabEntry[] {
  const index = tabs.findIndex((tab) => tab.key === key);
  const current = index < 0 ? undefined : tabs[index];
  if (!current || current.title === title) return tabs;
  const next = [...tabs];
  next[index] = { ...current, title };
  return next;
}

/** 只保留 keys 内的标签（保持原顺序）；集合未变化时返回原数组引用 */
export function retainTabs(tabs: TabEntry[], keys: readonly string[]): TabEntry[] {
  const allow = new Set(keys);
  const next = tabs.filter((tab) => allow.has(tab.key));
  return next.length === tabs.length ? tabs : next;
}

/**
 * 切回标签时要导航到的完整地址：`pathname + 该页最后一次的 query`。
 * 只做拼接与容错（search 少写前导 `?` 时补上），不读路由——纯函数便于单测。
 */
export function tabTarget(tabs: readonly TabEntry[], key: string): string {
  const search = tabs.find((tab) => tab.key === key)?.search ?? '';
  if (!search) return key;
  return search.startsWith('?') ? `${key}${search}` : `${key}?${search}`;
}

/** 菜单树摊平为一维（标签栏只按 path 反查，层级对标签无意义） */
export function flattenTabMenus(menus: readonly PageTabMenu[]): PageTabMenu[] {
  return menus.flatMap((menu) => [menu, ...flattenTabMenus(menu.children ?? [])]);
}

/**
 * 用当前 pathname 找出命中的菜单（最长前缀匹配）。
 * 例：`/bi/dataset/12` 命中 `/bi/dataset`——详情页标签因此能拿到父菜单名与图标。
 */
export function findActiveTabMenu(
  menus: readonly PageTabMenu[],
  pathname: string,
): PageTabMenu | undefined {
  const all = flattenTabMenus(menus);
  if (pathname === '/') {
    return all.find((menu) => menu.path === '/');
  }
  const candidates = all.filter(
    (menu) =>
      menu.path && menu.path !== '/' && (pathname === menu.path || pathname.startsWith(`${menu.path}/`)),
  );
  return candidates.sort((a, b) => b.path.length - a.path.length)[0];
}

/**
 * 首页标签的 key：菜单树里第一个有路径的节点（与宿主的 HomeRedirect 同源）。
 * 宿主显式传 `homeKey` 时以宿主为准——它的重定向目标可能另有实现。
 */
export function firstTabMenuPath(menus: readonly PageTabMenu[]): string {
  for (const menu of menus) {
    const child = firstTabMenuPath(menu.children ?? []);
    if (child) return child;
    if (menu.path) return menu.path;
  }
  return '';
}

/**
 * 标签 → 渲染项。
 * 标题优先级：页面自发布标题 > 命中的菜单名 > 路径本身（兜底，正常情况下不会走到）。
 * 图标取菜单节点归一化时带来的标识名（不是已解析的元素——`TabBar` 要的是字符串）。
 */
export function resolveTabItems(
  tabs: readonly TabEntry[],
  menus: readonly PageTabMenu[],
  homeKey: string,
): PageTabItem[] {
  return tabs.map((tab) => {
    const menu = findActiveTabMenu(menus, tab.key);
    return {
      key: tab.key,
      label: tab.title ?? menu?.label ?? tab.key,
      icon: menu?.icon || undefined,
      // 首页标签常驻不可关；其余可关（"至少留一个"由首页兜底）
      closable: tab.key !== homeKey,
    };
  });
}

/* ============================== store ============================== */
/*
 * 模块级单例（与 theme.ts 同一形态）。为什么必须是单例而不是 React state：
 * 标签要在**布局重挂载**之间存活——bi 的设计器/投放是无布局的全屏路由，会卸载整个管理端外壳，
 * 回来重挂载时若标签是组件局部 state，用户开的一排标签就全没了（DOC-05 §9.18 决策记录）。
 */

let entries: TabEntry[] = [];
let ownerId: string | number | undefined;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

/** 替换标签集合；引用未变（纯函数返回原数组）时不通知，避免无谓重渲染 */
function commit(next: TabEntry[]): void {
  if (next === entries) return;
  entries = next;
  emit();
}

export function subscribeTabs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 读当前标签集合（非响应式，命令式场景用） */
export function getTabEntries(): TabEntry[] {
  return entries;
}

/** React 侧读取标签集合：集合变化才触发重渲染 */
export function useTabEntries(): TabEntry[] {
  return useSyncExternalStore(subscribeTabs, getTabEntries, getTabEntries);
}

/** 记录一个已打开的页面（幂等）；`search` 是该页当前的查询串，用于切回时复原筛选 */
export function openTab(key: string, search?: string): void {
  commit(upsertTab(entries, key, search));
}

/** 关闭一个标签（不负责跳转，落点由调用方决定） */
export function closeTab(key: string): void {
  commit(removeTab(entries, key));
}

/** 页面发布自己的标签标题（命令式；详情页在数据到达后调用） */
export function publishTabTitle(key: string, title: string): void {
  commit(retitleTab(entries, key, title));
}

/** 只保留给定标签（关闭其他 / 关闭全部 / 权限变化后的清理都走它） */
export function retainTabEntries(keys: readonly string[]): void {
  commit(retainTabs(entries, keys));
}

/**
 * 对齐当前账号：账号变了才清空。
 *
 * **不能在布局挂载时无条件清空**——进设计器/投放会卸载整个管理端布局，
 * 回来重挂载时若清空，用户刚开的一排标签就没了。
 */
export function syncTabOwner(next?: string | number): void {
  if (ownerId === next) return;
  const prev = ownerId;
  ownerId = next;
  // 仅在明确从一个已有账号切换到另一个不同账号时才清空标签；
  // 首次赋值（从 undefined 变为用户 ID）属于初始加载完成，不应抹掉已打开的标签。
  if (prev !== undefined) {
    commit([]);
  }
}

/** 清空全部标签（登出、测试隔离用；重置归属账号与标签数据） */
export function clearTabs(): void {
  ownerId = undefined;
  commit([]);
}

/* ============================== hooks ============================== */

/**
 * 页面发布自己的标签栏标题。
 *
 * 菜单页不用调——标签标题默认取命中的菜单名。只有**菜单名不足以区分**的详情页才需要：
 * 例如 `/bi/dataset/12` 与 `/bi/dataset/34` 都命中「数据集管理」，不发布标题的话两个标签长得一模一样。
 *
 * `pathname` 显式传入（本库不引 react-router，无法自己读 location）；
 * 传 undefined / 空串表示"暂不发布"（例如详情还没加载出名字），此时回落到菜单名。
 */
export function useTabTitle(pathname: string, title?: string): void {
  useEffect(() => {
    if (!title) return;
    publishTabTitle(pathname, title);
  }, [pathname, title]);
}

/** 窄屏断点：768px（"手机宽度"档，与侧栏抽屉化的 lg 断点不同） */
export const NARROW_VIEWPORT_QUERY = '(max-width: 768px)';

/**
 * 窄屏（≤768px）下单张页签的宽度上限：桌面档 160px 在手机宽度下一次只看得到两张卡片。
 * 窄屏不做专用形态（管理端不以手机为主战场，抽屉式侧栏已覆盖导航）。
 */
export const NARROW_TAB_MAX_WIDTH = 108;

/**
 * 视口是否处于窄屏档（≤768px）。
 *
 * 为什么用 JS 而不是纯 CSS：需要按视口给组件传**数值属性**（`TabBar` 的 `maxWidth` 是内联 style，
 * CSS 覆盖不了）。首帧就同步求值，否则宽→窄切换的第一次渲染会闪一下桌面档布局。
 * SSR 下返回 false（按桌面档渲染）。
 */
export function useNarrowViewport(): boolean {
  const state = useSyncExternalStore(
    (listener) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
      const mq = window.matchMedia(NARROW_VIEWPORT_QUERY);
      mq.addEventListener('change', listener);
      return () => mq.removeEventListener('change', listener);
    },
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(NARROW_VIEWPORT_QUERY).matches,
    () => false,
  );
  return state;
}
