/**
 * 脏页登记：当前页面是否有未保存的修改。
 *
 * 全局唯一——因为同一时刻只有一个页面挂载（无页面缓存），页面在局部 state 里算出 dirty，
 * 用 `useUnsavedChanges(dirty)` 同步到这里，供两条离开路径共用：
 * - `UnsavedGuard`：链接驱动的离开（侧栏、面包屑、浏览器后退）用 useBlocker 拦截；
 * - `useLeaveConfirm`：命令式的离开（标签栏自己的 navigate）先弹确认再执行。
 * 共用同一个标记，才不会出现"一侧以为干净、另一侧以为脏"。
 */
import { create } from 'zustand';

interface UnsavedState {
  dirty: boolean;
  setDirty: (dirty: boolean) => void;
}

export const useUnsavedStore = create<UnsavedState>((set) => ({
  dirty: false,
  setDirty: (dirty) => set({ dirty }),
}));
