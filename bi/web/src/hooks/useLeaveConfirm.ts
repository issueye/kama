/**
 * 命令式离开确认：脏页时先弹确认，用户点了「离开」才执行后续动作。
 *
 * 为什么不用 `useBlocker`：标签栏关闭激活标签是一个**复合动作**——"删掉标签 + 跳到邻位"，
 * 而 `blocker.proceed()` 只会重放那次导航、带不了删除逻辑。所以这里先拦截确认，
 * 确认后再执行调用方的回调。
 *
 * 关键：确认通过后**必须先清掉脏标记**再 proceed，否则紧随其后的 `navigate()` 会被
 * `UnsavedGuard` 的 blocker 再拦一次（同一个动作弹两个确认框）。
 */
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { confirm } from 'chestnut';
import { useUnsavedStore } from '@/store/unsaved';

export function useLeaveConfirm(): (proceed: () => void) => void {
  const { t } = useTranslation('common');

  return useCallback(
    (proceed: () => void): void => {
      // 直接读 store 而非订阅渲染值：点击那一刻的真实状态，不受渲染时机影响
      if (!useUnsavedStore.getState().dirty) {
        proceed();
        return;
      }
      void confirm({
        title: t('unsaved.title'),
        content: t('unsaved.content'),
        okText: t('unsaved.leave'),
        cancelText: t('unsaved.stay'),
        danger: true,
      }).then((ok) => {
        if (!ok) return;
        useUnsavedStore.getState().setDirty(false);
        proceed();
      });
    },
    [t],
  );
}
