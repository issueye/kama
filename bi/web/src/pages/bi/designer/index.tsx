/**
 * 大屏设计器（F09~F12 + F17 核心）：全屏三栏布局，不套 MainLayout（DOC-03 §3.1）。
 * 顶栏：退出、名称与脏标记、撤销重做、缩放、网格/吸附、预览、保存；
 * 左：组件/图层面板；中：画布；右：配置面板。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { getScreen, saveScreenWidgets, updateScreen } from '@/api/screen';
import { saveCompositeFromWidgets } from '@/api/composite';
import { Canvas } from '@/editor/Canvas';
import { ConfigPanel } from '@/editor/ConfigPanel';
import { reassignGroupIdsForClones } from '@/editor/groups';
import { useDesignerShortcuts } from '@/editor/keys';
import { WidgetPanel } from '@/editor/WidgetPanel';
import { Button, ErrorState, Field, Input, Modal, Spinner, toast } from 'chestnut';
import { Icon } from 'chestnut';
import { usePermission } from '@/hooks/usePermission';
import { useScreenPolling } from '@/hooks/useWidgetData';
import { useEditorStore } from '@/store/editor';
import { PERM } from '@/types/permission';
import type { Widget } from '@/types/widget';
import { tempId } from '@/utils/id';

export default function DesignerPage() {
  const { t } = useTranslation('editor');
  const { id } = useParams<{ id: string }>();
  const screenId = id ? Number(id) : null;
  const perm = usePermission();

  const screen = useEditorStore((s) => s.screen);
  const widgets = useEditorStore((s) => s.widgets);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const dirty = useEditorStore((s) => s.dirty);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const fitWindow = useEditorStore((s) => s.fitWindow);
  const showGrid = useEditorStore((s) => s.showGrid);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [displayScale, setDisplayScale] = useState(0.5);
  // 另存为组合（#71）：选中组件 → 相对坐标归一化由后端完成
  const [compositeOpen, setCompositeOpen] = useState(false);
  const [compositeName, setCompositeName] = useState('');
  const [compositeCategory, setCompositeCategory] = useState('');
  const [compositeSaving, setCompositeSaving] = useState(false);
  const canComposite = perm.has(PERM.COMPOSITE_CREATE);

  const submitSaveComposite = useCallback(async (): Promise<void> => {
    const state = useEditorStore.getState();
    const targets = state.widgets.filter((w) => state.selectedIds.includes(w.id));
    if (targets.length === 0) {
      toast.error(t('designer.toast.selectFirst'));
      return;
    }
    if (!compositeName.trim()) {
      toast.error(t('designer.toast.nameRequired'));
      return;
    }
    setCompositeSaving(true);
    try {
      await saveCompositeFromWidgets({
        name: compositeName.trim(),
        category: compositeCategory,
        thumb: '',
        remark: `来源大屏：${state.screen?.name ?? ''}`,
        widgets: targets.map((w) => ({
          type: w.type,
          name: w.name,
          x: w.x,
          y: w.y,
          w: w.w,
          h: w.h,
          z: w.z,
          locked: w.locked,
          hidden: w.hidden,
          option: w.option,
          dataConfig: w.dataConfig,
        })),
      });
      toast.success(t('designer.toast.savedAsComposite', { name: compositeName.trim(), count: targets.length }));
      setCompositeOpen(false);
      setCompositeName('');
      setCompositeCategory('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('designer.toast.saveFailed'));
    } finally {
      setCompositeSaving(false);
    }
  }, [compositeName, compositeCategory, t]);
  // 屏属性脏标记在 store（setScreen/undo/redo 置脏，markScreenSaved 清除）；本地 state 接不上 ConfigPanel 的改动会永远为 false
  const screenDirty = useEditorStore((s) => s.screenDirty);
  const clipboard = useRef<Widget[]>([]);

  const canDesign = perm.has(PERM.SCREEN_DESIGN);

  // 加载大屏与组件（S1）
  useEffect(() => {
    if (screenId === null || Number.isNaN(screenId)) return;
    setLoading(true);
    setLoadError(null);
    getScreen(screenId)
      .then((detail) => useEditorStore.getState().load(screenId, detail))
      .catch((err: unknown) => setLoadError(err instanceof ApiError ? err : null))
      .finally(() => setLoading(false));
    return () => useEditorStore.getState().reset();
  }, [screenId]);

  const canvasCenter = useMemo(
    () => ({ x: (screen?.width ?? 1920) / 2 - 140, y: (screen?.height ?? 1080) / 2 - 100 }),
    [screen?.width, screen?.height],
  );

  // 保存（S2）：屏属性有改动先 PUT 屏，再全量保存组件，最后回填 tempId → id
  const save = useCallback(async (): Promise<void> => {
    const state = useEditorStore.getState();
    if (state.screenId === null) return;
    setSaving(true);
    try {
      if (screenDirty && state.screen) {
        await updateScreen(state.screenId, {
          name: state.screen.name,
          category: state.screen.category,
          width: state.screen.width,
          height: state.screen.height,
          bgColor: state.screen.bgColor,
          bgImage: state.screen.bgImage,
          // PUT 为全量替换语义（DOC-04 §3.7）：逐字段载荷必须显式携带，
          // 省略会被后端视为清空简介图并删除文件。
          thumb: state.screen.thumb,
          fitMode: state.screen.fitMode,
          theme: state.screen.theme,
          refreshInterval: state.screen.refreshInterval,
          remark: state.screen.remark,
        });
        useEditorStore.getState().markScreenSaved();
      }
      const resp = await saveScreenWidgets(state.screenId, state.widgets);
      useEditorStore.getState().applySavedIds(resp.widgets);
      toast.success(t('designer.toast.screenSaved'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('designer.toast.screenSaveFailed'), { duration: 6000 });
    } finally {
      setSaving(false);
    }
  }, [screenDirty]);

  // 脏状态拦截浏览器关闭/刷新（S3）
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // 屏级轮询：绑定了数据集的组件保持实时
  useScreenPolling(widgets, screen?.refreshInterval ?? 0);

  useDesignerShortcuts({
    enabled: () => canDesign && !loading,
    onDelete: () => useEditorStore.getState().removeSelected(),
    onUndo: () => useEditorStore.getState().undo(),
    onRedo: () => useEditorStore.getState().redo(),
    onCut: () => {
      const targets = widgets.filter((w) => selectedIds.includes(w.id) && !w.locked);
      if (targets.length === 0) return;
      clipboard.current = targets;
      toast.success(t('designer.toast.cut', { count: targets.length }), { key: 'designer-copy' });
      useEditorStore.getState().removeSelected();
    },
    onCopy: () => {
      clipboard.current = widgets.filter((w) => selectedIds.includes(w.id) && !w.locked);
      if (clipboard.current.length > 0) toast.success(t('designer.toast.copied', { count: clipboard.current.length }), { key: 'designer-copy' });
    },
    onPaste: () => {
      // 粘贴体组 id 重分配：与原组解耦（多成员自成一组，单成员不再编组）
      const clones = reassignGroupIdsForClones(
        clipboard.current.map((w, i) => ({
          ...structuredClone(w),
          id: tempId(),
          serverId: undefined,
          x: w.x + 20,
          y: w.y + 20,
          name: clipboard.current.length > 1 ? `${w.name} ${i + 1}` : w.name,
        })),
      );
      for (const clone of clones) clone.tempId = clone.id;
      useEditorStore.getState().appendWidgets(clones);
    },
    onDuplicate: () => useEditorStore.getState().duplicateSelected(),
    onNudge: (dx, dy) => useEditorStore.getState().moveSelected(dx, dy),
    onSelectAll: () => useEditorStore.getState().select(widgets.filter((w) => !w.locked).map((w) => w.id)),
    onSave: () => void save(),
    onEscape: () => useEditorStore.getState().select([]),
    onRaise: () => useEditorStore.getState().reorder('up'),
    onLower: () => useEditorStore.getState().reorder('down'),
    onGroup: () => useEditorStore.getState().groupSelected(),
    onUngroup: () => useEditorStore.getState().ungroupSelected(),
  });

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas">
        <Spinner size={22} className="text-ink-brand" />
        <span className="ml-2 text-sm text-ink-2">{t('designer.loading')}</span>
      </div>
    );
  }

  if (loadError || !screen || screenId === null) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas p-8">
        <ErrorState
          description={loadError?.message ?? t('designer.error.notFound')}
          traceId={loadError?.traceId}
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  const toolbarBtn = (active: boolean) =>
    `h-7 rounded px-2 text-xs transition-colors ${
      active ? 'bg-brand-subtle text-ink-brand' : 'text-ink-2 hover:bg-canvas hover:text-ink'
    }`;

  return (
    <div className="flex h-screen min-h-0 flex-col bg-canvas" data-scope="admin">
      {/* 顶栏 */}
      <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-surface px-3">
        <Link
          to="/bi/screen"
          onClick={(e) => {
            if (dirty && !window.confirm(t('designer.confirmLeave'))) e.preventDefault();
          }}
          className="flex items-center gap-1 rounded px-2 py-1.5 text-13 text-ink-2 transition-colors hover:bg-canvas hover:text-ink"
        >
          <Icon name="logout" size={14} className="rotate-180" />
          {t('designer.exit')}
        </Link>
        <span className="ml-1 text-13 font-medium text-ink">{screen.name}</span>
        {dirty ? <span className="text-xs text-warning">{t('designer.unsaved')}</span> : null}

        <span className="mx-2 h-5 w-px bg-line" />

        <button type="button" className={toolbarBtn(false)} disabled={!canUndo} onClick={() => useEditorStore.getState().undo()}>
          {t('designer.undo')}
        </button>
        <button type="button" className={toolbarBtn(false)} disabled={!canRedo} onClick={() => useEditorStore.getState().redo()}>
          {t('designer.redo')}
        </button>

        <span className="mx-2 h-5 w-px bg-line" />

        <button
          type="button"
          className={toolbarBtn(fitWindow)}
          onClick={() => useEditorStore.getState().setView({ fitWindow: true, panX: 0, panY: 0 })}
          title={t('designer.fitWindowTitle')}
        >
          {t('designer.fitWindow')}
        </button>
        <button
          type="button"
          className={toolbarBtn(false)}
          onClick={() => useEditorStore.getState().setView({ fitWindow: false, scale: 1, panX: 0, panY: 0 })}
          title={t('designer.view100Title')}
        >
          {t('designer.view100')}
        </button>
        <button
          type="button"
          className={toolbarBtn(false)}
          disabled={fitWindow}
          onClick={() => useEditorStore.getState().setView({ scale: Math.max(0.05, Math.round((displayScale - 0.1) * 10) / 10) })}
          aria-label={t('designer.zoomOut')}
        >
          −
        </button>
        <span className="w-12 text-center text-xs tabular-nums text-ink-2">{Math.round(displayScale * 100)}%</span>
        <button
          type="button"
          className={toolbarBtn(false)}
          disabled={fitWindow}
          onClick={() => useEditorStore.getState().setView({ scale: Math.min(2, Math.round((displayScale + 0.1) * 10) / 10) })}
          aria-label={t('designer.zoomIn')}
        >
          +
        </button>
        <button type="button" className={toolbarBtn(showGrid)} onClick={() => useEditorStore.getState().setView({ showGrid: !showGrid })}>
          {t('designer.grid')}
        </button>
        <button type="button" className={toolbarBtn(snapEnabled)} onClick={() => useEditorStore.getState().setView({ snapEnabled: !snapEnabled })}>
          {t('designer.snap')}
        </button>

        <span className="flex-1" />

        {canComposite && selectedIds.length > 0 ? (
          <Button variant="ghost" size="sm" icon="layers" onClick={() => setCompositeOpen(true)}>
            {t('designer.saveAsComposite')}
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" icon="eye" onClick={() => window.open(`/screen/${screenId}/preview`, '_blank')}>
          {t('actions.preview', { ns: 'common' })}
        </Button>
        {canDesign ? (
          <Button variant="primary" size="sm" icon="save" loading={saving} onClick={() => void save()}>
            {t('actions.save', { ns: 'common' })}
          </Button>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1">
        <WidgetPanel canvasCenter={canvasCenter} />
        <div className="min-w-0 flex-1">
          <Canvas onScaleChange={setDisplayScale} />
        </div>
        <ConfigPanel />
      </div>

      {/* 另存为组合（#71） */}
      <Modal
        open={compositeOpen}
        onClose={() => setCompositeOpen(false)}
        title={t('designer.composite.title', { count: selectedIds.length })}
        width="md"
      >
        <Field label={t('designer.composite.name')}>
          <Input value={compositeName} onChange={(e) => setCompositeName(e.target.value)} placeholder={t('designer.composite.namePlaceholder')} />
        </Field>
        <Field label={t('designer.composite.category')}>
          <Input value={compositeCategory} onChange={(e) => setCompositeCategory(e.target.value)} placeholder={t('designer.composite.categoryPlaceholder')} />
        </Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setCompositeOpen(false)}>{t('actions.cancel', { ns: 'common' })}</Button>
          <Button loading={compositeSaving} onClick={() => void submitSaveComposite()}>{t('designer.composite.save')}</Button>
        </div>
      </Modal>

      {/* 快捷键提示条 */}
      <footer className="flex h-7 shrink-0 items-center gap-3 border-t border-line bg-surface px-3 text-xs text-ink-3">
        <span>{t('designer.tips.canvas')}</span>
        <span>{t('designer.tips.save')}</span>
        <span>{t('designer.tips.nudge')}</span>
        <span>{t('designer.tips.group')}</span>
        <span className="ml-auto">
          {t('designer.footer.selection', { selected: selectedIds.length, total: widgets.length })}
        </span>
      </footer>
    </div>
  );
}
