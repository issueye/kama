import { useEffect, useLayoutEffect } from 'react';

/**
 * 服务端渲染安全的 `useLayoutEffect`。
 *
 * 需要"挂载后立刻量真实尺寸再定位"的浮层组件（`Dropdown` / `SideMenu` / `IconPicker`）
 * 都依赖 layout 阶段；但 SSR 阶段没有 DOM，React 会警告 `useLayoutEffect does nothing
 * on the server`，所以在服务端退化成 `useEffect`（此时浮层本来也不渲染，无影响）。
 *
 * 库内部工具，不从 `src/index.ts` 导出。
 */
export const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
