import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { getComposite, listComposites } from '@/api/composite';
import { Icon } from 'chestnut';
import { Input, toast } from 'chestnut';
import { usePermission } from '@/hooks/usePermission';
import { useEditorStore } from '@/store/editor';
import { PERM } from '@/types/permission';
import type { CompositeListItem } from '@/types/composite';
import { compositeToRuntime } from '@/types/composite';
import { groupIdOf } from './groups';
import { listWidgetDefs } from '@/widgets/registry';
import { ContextMenu } from './ContextMenu';

export function WidgetPanel({ canvasCenter }: { canvasCenter: { x: number; y: number } }) {
  const { t } = useTranslation('editor');
  const [tab, setTab] = useState<'widgets' | 'layers'>('widgets');
  const [keyword, setKeyword] = useState('');
  const defs = listWidgetDefs().filter((d) => d.label.includes(keyword.trim()));
  const widgets = useEditorStore((s) => s.widgets);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const screen = useEditorStore((s) => s.screen);

  const add = (type: (typeof defs)[number]['type']): void => {
    // 落点：画布中心附近，带一点随机偏移避免完全重叠
    useEditorStore.getState().addWidget(type, {
      x: canvasCenter.x - 150 + Math.random() * 60,
      y: canvasCenter.y - 100 + Math.random() * 40,
    });
  };

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; placement: 'before' | 'after' } | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = useState<{ visible: boolean; x: number; y: number }>({
    visible: false,
    x: 0,
    y: 0,
  });

  const selectedWidgets = widgets.filter((w) => selectedIds.includes(w.id));
  const hasLocked = selectedWidgets.some((w) => w.locked);
  const allLocked = selectedWidgets.length > 0 && selectedWidgets.every((w) => w.locked);
  const canGroup = selectedIds.length >= 2;
  const hasGroup = selectedWidgets.some((w) => Boolean(groupIdOf(w)));

  // 组合分组：设计器内复用组合（拖入落点走 Canvas 的 composite drop 协议）
  const perm = usePermission();
  const canUseComposite = perm.has(PERM.COMPOSITE_USE);
  const [composites, setComposites] = useState<CompositeListItem[]>([]);
  const [compositeOpen, setCompositeOpen] = useState(false);
  useEffect(() => {
    if (!canUseComposite) return;
    listComposites({ page: 1, pageSize: 50 })
      .then((res) => setComposites(res.list))
      .catch(() => undefined);
  }, [canUseComposite]);

  const dropCompositeAtCenter = async (row: CompositeListItem): Promise<void> => {
    try {
      const detail = await getComposite(row.id);
      const clones = compositeToRuntime(detail.widgets, {
        x: Math.round(canvasCenter.x - detail.width / 2),
        y: Math.round(canvasCenter.y - detail.height / 2),
      });
      if (clones.length === 0) {
        toast.error(t('editor.toast.compositeEmpty'));
        return;
      }
      useEditorStore.getState().appendWidgets(clones);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('editor.toast.compositeFailed'));
    }
  };

  return (
    <div className="flex h-full min-h-0 w-60 shrink-0 flex-col border-r border-line bg-surface">
      <div className="flex shrink-0 border-b border-line">
        {(
          [
            ['widgets', t('editor.tab.widgets')],
            ['layers', t('editor.tab.layers')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex-1 py-2 text-13 transition-colors ${
              tab === key ? 'border-b-2 border-brand font-medium text-ink-brand' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'widgets' ? (
        <div className="min-h-0 flex-1 overflow-auto p-2">
          <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t('editor.searchPlaceholder')} className="mb-2" />
          <div className="flex flex-col gap-3">
            {[...new Set(defs.map((d) => d.group))].map((group) => (
              <div key={group}>
                <p className="px-1 pb-1 text-xs text-ink-3">{t(`editor.group.${group}`)}</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {defs
                    .filter((d) => d.group === group)
                    .map((def) => (
                      <button
                        key={def.type}
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/bi-widget-type', def.type);
                          e.dataTransfer.setData('text/plain', def.type);
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        onClick={() => add(def.type)}
                        className="flex flex-col items-center gap-1 rounded border border-line bg-canvas px-2 py-2.5 text-xs text-ink-2 transition-colors hover:border-brand/50 hover:text-ink-brand cursor-grab active:cursor-grabbing"
                      >
                        <Icon name={def.icon} size={16} />
                        {t(`def.${def.type}`, { ns: 'widgets' })}
                      </button>
                    ))}
                </div>
              </div>
            ))}
            {canUseComposite ? (
              <div>
                <div className="flex items-center justify-between px-1 pb-1">
                  <p className="text-xs text-ink-3">{t('editor.composite.group')}</p>
                  <button
                    type="button"
                    className="text-xs text-ink-brand hover:underline"
                    onClick={() => setCompositeOpen((v) => !v)}
                  >
                    {compositeOpen ? t('actions.collapse', { ns: 'common' }) : t('actions.expand', { ns: 'common' })}
                  </button>
                </div>
                {compositeOpen ? (
                  composites.length === 0 ? (
                    <p className="px-1 py-2 text-xs text-ink-3">{t('editor.composite.empty')}</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5">
                      {composites
                        .filter((c) => c.name.includes(keyword.trim()))
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData('application/bi-composite-id', String(c.id));
                              e.dataTransfer.setData('application/bi-composite-w', String(c.width));
                              e.dataTransfer.setData('application/bi-composite-h', String(c.height));
                              e.dataTransfer.effectAllowed = 'copy';
                            }}
                            onClick={() => void dropCompositeAtCenter(c)}
                            title={t('editor.composite.itemTitle', { name: c.name, count: c.widgetCount })}
                            className="flex flex-col items-center gap-1 rounded border border-line bg-canvas px-2 py-2.5 text-xs text-ink-2 transition-colors hover:border-brand/50 hover:text-ink-brand cursor-grab active:cursor-grabbing"
                          >
                            <Icon name="layers" size={16} />
                            <span className="w-full truncate text-center">{c.name}</span>
                          </button>
                        ))}
                    </div>
                  )
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div
          className="min-h-0 flex-1 overflow-auto p-2"
          onDragLeave={(e) => {
            // 离开整个图层容器时清空目标
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDropTarget(null);
            }
          }}
        >
          {/* 画布根容器节点（Delphi Form 模型） */}
          <div
            onClick={() => useEditorStore.getState().select([])}
            className={`mb-2.5 flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-all cursor-pointer select-none border ${
              selectedIds.length === 0
                ? 'bg-brand/15 border-brand/50 text-ink-brand shadow-sm'
                : 'bg-canvas/50 border-line text-ink-2 hover:bg-canvas hover:text-ink'
            }`}
            title={t('editor.layers.rootTitle')}
          >
            <Icon name="fullscreen" size={15} className={selectedIds.length === 0 ? 'text-brand' : 'text-ink-3'} />
            <span className="truncate flex-1 font-medium">{screen?.name || t('editor.layers.rootName')}</span>
            <span className="font-mono text-[10px] text-ink-3">
              {screen?.width ?? 1920}×{screen?.height ?? 1080}
            </span>
          </div>

          <div className="mb-1 flex items-center justify-between px-1 text-[11px] font-semibold text-ink-3">
            <span>{t('editor.layers.count', { count: widgets.length })}</span>
            <span className="text-[10px] font-normal">{t('editor.layers.upperOnTop')}</span>
          </div>

          {widgets.length === 0 ? <p className="py-6 text-center text-xs text-ink-3">{t('editor.layers.empty')}</p> : null}

          {/* 图层树渲染：编组组件聚合为折叠节点 */}
          {(() => {
            const items: Array<
              | { type: 'single'; widget: (typeof widgets)[number] }
              | { type: 'group'; groupId: string; members: typeof widgets }
            > = [];
            const handledGroups = new Set<string>();

            const reversedWidgets = [...widgets].reverse();
            for (const widget of reversedWidgets) {
              const gid = groupIdOf(widget);
              if (!gid) {
                items.push({ type: 'single', widget });
              } else if (!handledGroups.has(gid)) {
                handledGroups.add(gid);
                const groupMembers = reversedWidgets.filter((w) => groupIdOf(w) === gid);
                items.push({ type: 'group', groupId: gid, members: groupMembers });
              }
            }

            return items.map((item) => {
              if (item.type === 'single') {
                const widget = item.widget;
                const isDragging = draggedId === widget.id;
                const isTarget = dropTarget?.id === widget.id;

                return (
                  <div
                    key={widget.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', widget.id);
                      e.dataTransfer.effectAllowed = 'move';
                      setDraggedId(widget.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!draggedId || draggedId === widget.id) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const isTopHalf = e.clientY - rect.top < rect.height / 2;
                      const placement = isTopHalf ? 'before' : 'after';
                      if (dropTarget?.id !== widget.id || dropTarget?.placement !== placement) {
                        setDropTarget({ id: widget.id, placement });
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedId && dropTarget && draggedId !== dropTarget.id) {
                        useEditorStore.getState().moveLayer(draggedId, dropTarget.id, dropTarget.placement);
                      }
                      setDraggedId(null);
                      setDropTarget(null);
                    }}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDropTarget(null);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!selectedIds.includes(widget.id)) {
                        useEditorStore.getState().select([widget.id]);
                      }
                      setContextMenu({ visible: true, x: e.clientX, y: e.clientY });
                    }}
                    className={`group relative flex items-center gap-1 rounded px-1.5 py-1.5 text-13 transition-colors cursor-grab active:cursor-grabbing select-none ${
                      isDragging
                        ? 'opacity-40 bg-slate-800/40'
                        : selectedIds.includes(widget.id)
                          ? 'bg-brand-subtle'
                          : 'hover:bg-canvas'
                    }`}
                  >
                    {isTarget && (
                      <div
                        className={`absolute left-0 right-0 z-30 flex items-center pointer-events-none ${
                          dropTarget.placement === 'before' ? '-top-0.5' : '-bottom-0.5'
                        }`}
                      >
                        <span className="size-1.5 rounded-full bg-brand" />
                        <span className="h-0.5 flex-1 bg-brand" />
                      </div>
                    )}

                    <button
                      type="button"
                      aria-label={widget.hidden ? t('editor.layers.show') : t('editor.layers.hide')}
                      onClick={(e) => {
                        e.stopPropagation();
                        useEditorStore.getState().toggleHidden(widget.id);
                      }}
                      className={`flex size-6 shrink-0 items-center justify-center rounded hover:bg-line/60 ${widget.hidden ? 'text-ink-dis' : 'text-ink-2'}`}
                    >
                      <Icon name={widget.hidden ? 'close' : 'eye'} size={13} />
                    </button>
                    <button
                      type="button"
                      aria-label={widget.locked ? t('editor.layers.unlock') : t('editor.layers.lock')}
                      onClick={(e) => {
                        e.stopPropagation();
                        useEditorStore.getState().toggleLock(widget.id);
                      }}
                      className={`flex size-6 shrink-0 items-center justify-center rounded hover:bg-line/60 ${widget.locked ? 'text-warning' : 'text-ink-2'}`}
                    >
                      <Icon name={widget.locked ? 'lock' : 'unlock'} size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => useEditorStore.getState().select([widget.id])}
                      className="min-w-0 flex-1 truncate text-left text-ink"
                      title={widget.name}
                    >
                      {widget.name}
                    </button>
                    <span className="flex opacity-0 transition-opacity group-hover:opacity-100 shrink-0">
                      <button
                        type="button"
                        aria-label={t('editor.ctx.up')}
                        onClick={(e) => {
                          e.stopPropagation();
                          useEditorStore.getState().select([widget.id]);
                          useEditorStore.getState().reorder('up');
                        }}
                        className="flex size-6 items-center justify-center rounded text-ink-3 hover:bg-line/60 hover:text-ink"
                      >
                        <Icon name="chevron-down" size={12} className="rotate-180" />
                      </button>
                      <button
                        type="button"
                        aria-label={t('editor.ctx.down')}
                        onClick={(e) => {
                          e.stopPropagation();
                          useEditorStore.getState().select([widget.id]);
                          useEditorStore.getState().reorder('down');
                        }}
                        className="flex size-6 items-center justify-center rounded text-ink-3 hover:bg-line/60 hover:text-ink"
                      >
                        <Icon name="chevron-down" size={12} />
                      </button>
                    </span>
                  </div>
                );
              }

              // 编组节点
              const { groupId, members } = item;
              const isCollapsed = collapsedGroups[groupId] ?? false;
              const allHidden = members.every((w) => w.hidden);
              const allLocked = members.every((w) => w.locked);
              const allSelected = members.every((w) => selectedIds.includes(w.id));
              const someSelected = members.some((w) => selectedIds.includes(w.id));

              return (
                <div key={groupId} className="flex flex-col gap-0.5 rounded border border-line/60 bg-canvas/30 p-0.5 mb-1.5">
                  {/* 编组头 */}
                  <div
                    className={`flex items-center gap-1 rounded px-1.5 py-1 text-xs select-none transition-colors cursor-pointer ${
                      allSelected ? 'bg-brand-subtle text-ink-brand font-medium' : someSelected ? 'bg-brand/10 text-ink-brand' : 'hover:bg-canvas'
                    }`}
                    onClick={() => {
                      useEditorStore.getState().select(members.map((w) => w.id));
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      useEditorStore.getState().select(members.map((w) => w.id));
                      setContextMenu({ visible: true, x: e.clientX, y: e.clientY });
                    }}
                  >
                    <button
                      type="button"
                      aria-label={isCollapsed ? t('editor.layers.expandGroup') : t('editor.layers.collapseGroup')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollapsedGroups((prev) => ({ ...prev, [groupId]: !isCollapsed }));
                      }}
                      className="flex size-5 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-line/60 hover:text-ink"
                    >
                      <Icon name="chevron-down" size={11} className={`transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
                    </button>

                    <button
                      type="button"
                      aria-label={allHidden ? t('editor.layers.showGroup') : t('editor.layers.hideGroup')}
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextHidden = !allHidden;
                        members.forEach((w) => {
                          if (w.hidden !== nextHidden) useEditorStore.getState().toggleHidden(w.id);
                        });
                      }}
                      className={`flex size-5 shrink-0 items-center justify-center rounded hover:bg-line/60 ${allHidden ? 'text-ink-dis' : 'text-ink-2'}`}
                      title={allHidden ? t('editor.layers.showGroup') : t('editor.layers.hideGroup')}
                    >
                      <Icon name={allHidden ? 'close' : 'eye'} size={12} />
                    </button>

                    <button
                      type="button"
                      aria-label={allLocked ? t('editor.layers.unlockGroup') : t('editor.layers.lockGroup')}
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextLocked = !allLocked;
                        members.forEach((w) => {
                          if (w.locked !== nextLocked) useEditorStore.getState().toggleLock(w.id);
                        });
                      }}
                      className={`flex size-5 shrink-0 items-center justify-center rounded hover:bg-line/60 ${allLocked ? 'text-warning' : 'text-ink-2'}`}
                      title={allLocked ? t('editor.layers.unlockGroup') : t('editor.layers.lockGroup')}
                    >
                      <Icon name={allLocked ? 'lock' : 'unlock'} size={12} />
                    </button>

                    <div className="flex flex-1 items-center gap-1 min-w-0 font-medium">
                      <span className="truncate">{t('editor.layers.group', { count: members.length })}</span>
                    </div>

                    <span className="shrink-0 rounded bg-brand/10 px-1 py-0.2 text-[9px] text-ink-brand">
                      {t('editor.layers.groupBadge')}
                    </span>
                  </div>

                  {/* 组内成员列表（可折叠） */}
                  {!isCollapsed && (
                    <div className="flex flex-col gap-0.5 pl-3.5 border-l border-line/40 ml-2 my-0.5">
                      {members.map((widget) => (
                        <div
                          key={widget.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            useEditorStore.getState().select([widget.id]);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            useEditorStore.getState().select([widget.id]);
                            setContextMenu({ visible: true, x: e.clientX, y: e.clientY });
                          }}
                          className={`flex items-center gap-1 rounded px-1.5 py-1 text-xs select-none transition-colors cursor-pointer ${
                            selectedIds.length === 1 && selectedIds[0] === widget.id
                              ? 'bg-brand-subtle font-medium text-ink-brand'
                              : 'hover:bg-canvas text-ink-2'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              useEditorStore.getState().toggleHidden(widget.id);
                            }}
                            className={`flex size-5 shrink-0 items-center justify-center rounded hover:bg-line/60 ${widget.hidden ? 'text-ink-dis' : 'text-ink-3'}`}
                          >
                            <Icon name={widget.hidden ? 'close' : 'eye'} size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              useEditorStore.getState().toggleLock(widget.id);
                            }}
                            className={`flex size-5 shrink-0 items-center justify-center rounded hover:bg-line/60 ${widget.locked ? 'text-warning' : 'text-ink-3'}`}
                          >
                            <Icon name={widget.locked ? 'lock' : 'unlock'} size={11} />
                          </button>
                          <span className="min-w-0 flex-1 truncate text-left" title={widget.name}>
                            {widget.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            });
          })()}
        </div>
      )}

      {tab === 'widgets' ? (
        <div className="shrink-0 border-t border-line px-2 py-1.5">
          <p className="text-xs text-ink-3">{t('editor.hint.clickToAdd')}</p>
        </div>
      ) : null}

      {/* 图层右键上下文菜单浮层 */}
      {contextMenu.visible && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          selectedCount={selectedIds.length}
          hasLocked={hasLocked}
          allLocked={allLocked}
          canGroup={canGroup}
          hasGroup={hasGroup}
          onClose={() => setContextMenu((prev) => ({ ...prev, visible: false }))}
          onDuplicate={() => useEditorStore.getState().duplicateSelected()}
          onDelete={() => useEditorStore.getState().removeSelected()}
          onGroup={() => useEditorStore.getState().groupSelected()}
          onUngroup={() => useEditorStore.getState().ungroupSelected()}
          onToggleLock={() => {
            selectedIds.forEach((id) => useEditorStore.getState().toggleLock(id));
          }}
          onToggleHidden={() => {
            selectedIds.forEach((id) => useEditorStore.getState().toggleHidden(id));
          }}
          onReorder={(action) => useEditorStore.getState().reorder(action)}
          onAlign={(mode) => useEditorStore.getState().alignSelected(mode)}
          onDistribute={(axis) => useEditorStore.getState().distributeSelected(axis)}
          onSelectAll={() => {
            const nonLocked = widgets.filter((w) => !w.locked).map((w) => w.id);
            useEditorStore.getState().select(nonLocked);
          }}
        />
      )}
    </div>
  );
}
