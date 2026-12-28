/**
 * 脏页离开守卫（宿主实现）。
 *
 * 迁移前的实现依赖 react-router 的 `useBlocker`（data router）。框架统一用
 * `<BrowserRouter>`（声明式路由），`useBlocker` 在非 data router 下不可用，
 * 因此这里改用两条与路由实现无关的路径：
 *   1. 捕获阶段的链接点击拦截：侧栏/面包屑等 `<a>` 跳转在有未保存修改时先弹确认；
 *   2. `beforeunload`：刷新或关闭标签页时让浏览器给出原生确认。
 *
 * 链接驱动的离开走本守卫；标签栏关闭/离开确认走框架 PageTabs 的 confirmLeave
 * 钩子（App 注入 useLeaveConfirm，P3-5 已贯通）。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ConfirmModal } from 'chestnut';
import { useUnsavedStore } from '@/store/unsaved';

export function UnsavedGuard(): ReactNode {
  const { t } = useTranslation('common');
  const navigate = useNavigate();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  // 1. 链接点击拦截：同源 <a> 且目标路径与当前不同时，先确认再跳。
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      if (!useUnsavedStore.getState().dirty) return;
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;

      const anchor = (event.target as HTMLElement | null)?.closest('a');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('http') || href.startsWith('#')) return;
      if (anchor.getAttribute('target') === '_blank') return;
      if (href === `${window.location.pathname}${window.location.search}`) return;

      event.preventDefault();
      event.stopPropagation();
      setPendingHref(href);
    };

    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // 2. 刷新/关闭标签页：浏览器原生确认。
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!useUnsavedStore.getState().dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  if (!pendingHref) return null;

  return (
    <ConfirmModal
      open
      danger
      title={t('unsaved.title')}
      content={t('unsaved.content')}
      okText={t('unsaved.leave')}
      cancelText={t('unsaved.stay')}
      onClose={() => setPendingHref(null)}
      onConfirm={() => {
        const href = pendingHref;
        setPendingHref(null);
        useUnsavedStore.getState().setDirty(false);
        navigate(href);
      }}
    />
  );
}
