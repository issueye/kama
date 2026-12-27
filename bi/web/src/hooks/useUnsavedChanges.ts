/**
 * 页面登记自己的脏状态（有无未保存修改），供离开拦截使用。
 *
 * 用法：页面把本地算出的 dirty 传进来，卸载时自动复位——
 * `useUnsavedChanges(isDirty)`。
 *
 * 复位很重要：页面卸载后若标记还留着，下一次无关的导航会被误拦。
 */
import { useEffect } from 'react';
import { useUnsavedStore } from '@/store/unsaved';

export function useUnsavedChanges(dirty: boolean): void {
  const setDirty = useUnsavedStore((state) => state.setDirty);

  useEffect(() => {
    setDirty(dirty);
  }, [dirty, setDirty]);

  // setDirty 是 store 的稳定引用，这条只在卸载时执行
  useEffect(() => () => setDirty(false), [setDirty]);
}
