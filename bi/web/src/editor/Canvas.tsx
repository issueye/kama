/**
 * 画布（DOC-03 §6.1/§6.2 Canvas）：
 * 逻辑坐标 → 屏幕：CSS transform: scale(displayScale)；组件绝对定位在未缩放坐标系内。
 * pointer 事件一律先除以 scale 回逻辑坐标；空白处点击取消选中，拖空白为框选。
 * 传给 memo 化 WidgetFrame 的回调一律 useCallback 固定，否则每次渲染换新引用会让 memo 失效。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useEditorStore } from '@/store/editor';
import { groupIdOf, groupMembersOf } from './groups';
import { marqueeSelect, toLogical, type Point, type Rect } from './geometry';
import { useDragResize } from './useDragResize';
import { WidgetFrame } from './WidgetFrame';
import { ContextMenu } from './ContextMenu';
import { ApiError } from '@/api/http';
import { getComposite } from '@/api/composite';
import { toast } from 'chestnut';
import type { Widget, WidgetType } from '@/types/widget';
import { compositeToRuntime } from '@/types/composite';
import { getWidgetDef } from '@/widgets/registry';
import i18n from '@/i18n';

/** 组合落点：拉取详情 → 相对坐标+落点偏移 → 一次历史入库并选中 */
async function dropComposite(compositeId: number, origin: { x: number; y: number }): Promise<void> {
  if (!Number.isFinite(compositeId) || compositeId <= 0) return;
  try {
    const detail = await getComposite(compositeId);
    const clones = compositeToRuntime(detail.widgets, origin);
    if (clones.length === 0) {
      toast.error(i18n.t('editor.toast.compositeEmpty', { ns: 'editor' }));
      return;
    }
    useEditorStore.getState().appendWidgets(clones);
  } catch (err) {
    toast.error(err instanceof ApiError ? err.message : i18n.t('editor.toast.compositeFailed', { ns: 'editor' }));
  }
}

const GRID = 10;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

export function Canvas({ onScaleChange }: { onScaleChange?: (scale: number) => void }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [marquee, setMarquee] = useState<{ start: Point; current: Point } | null>(null);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ visible: boolean; x: number; y: number }>({
    visible: false,
    x: 0,
    y: 0,
  });

  const screen = useEditorStore((s) => s.screen);
  const widgets = useEditorStore((s) => s.widgets);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const fitWindow = useEditorStore((s) => s.fitWindow);
  const manualScale = useEditorStore((s) => s.scale);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const showGrid = useEditorStore((s) => s.showGrid);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const previewRects = useEditorStore((s) => s.previewRects);
  const guideLines = useEditorStore((s) => s.guideLines);

  const theme = screen?.theme ?? 'dark';
  const W = screen?.width ?? 1920;
  const H = screen?.height ?? 1080;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setViewport({ w: el.clientWidth, h: el.clientHeight });
    });
    observer.observe(el);
    setViewport({ w: el.clientWidth, h: el.clientHeight });
    return () => observer.disconnect();
  }, []);

  // 空格键监听：临时切换抓手平移模式
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === 'Space' && !isTypingTarget(e.target)) {
        setIsSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const fitScale = Math.min((viewport.w - 48) / W, (viewport.h - 48) / H);
  const displayScale = Math.min(Math.max(fitWindow ? (Number.isFinite(fitScale) && fitScale > 0 ? fitScale : 0.1) : manualScale, 0.05), 2);
  const origin = {
    x: (viewport.w - W * displayScale) / 2 + (fitWindow ? 0 : panX),
    y: (viewport.h - H * displayScale) / 2 + (fitWindow ? 0 : panY),
  };

  useEffect(() => {
    onScaleChange?.(displayScale);
  }, [displayScale, onScaleChange]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  /** 画布左上角在视口中的位置；ref 读取避免把它塞进回调依赖 */
  const originRef = useRef(origin);
  originRef.current = origin;
  const originOf = useCallback((): { x: number; y: number } => {
    const el = containerRef.current;
    return {
      x: originRef.current.x + (el?.offsetLeft ?? 0),
      y: originRef.current.y + (el?.offsetTop ?? 0),
    };
  }, []);

  // Ctrl/Cmd + 滚轮以指针为锚点缩放
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();

      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      const curOrigin = originRef.current;
      const lx = (px - curOrigin.x) / displayScale;
      const ly = (py - curOrigin.y) / displayScale;

      const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
      const nextScale = Math.min(2, Math.max(0.05, Math.round(displayScale * zoomFactor * 100) / 100));
      if (nextScale === displayScale) return;

      const targetOriginX = px - lx * nextScale;
      const targetOriginY = py - ly * nextScale;

      const baseOriginX = (viewport.w - W * nextScale) / 2;
      const baseOriginY = (viewport.h - H * nextScale) / 2;

      const nextPanX = targetOriginX - baseOriginX;
      const nextPanY = targetOriginY - baseOriginY;

      useEditorStore.getState().setView({
        fitWindow: false,
        scale: nextScale,
        panX: Math.round(nextPanX),
        panY: Math.round(nextPanY),
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [displayScale, viewport.w, viewport.h, W, H]);

  /**
   * 拖拽用：选中组件的当前矩形。必须读实时 store 而非渲染闭包——
   * onBodyPointerDown 里 select() 同步生效后 begin 冻结起点，此刻渲染尚未重跑，
   * 闭包版本会漏掉刚选中的组件；同时引用恒定，配合 WidgetFrame 的 memo。
   */
  const getStartRects = useCallback((): Record<string, Rect> => {
    const { widgets, selectedIds, previewRects } = useEditorStore.getState();
    const ids = new Set(selectedIds);
    const rects: Record<string, Rect> = {};
    for (const widget of widgets) {
      if (!ids.has(widget.id)) continue;
      const preview = previewRects?.[widget.id];
      rects[widget.id] = preview ?? { x: widget.x, y: widget.y, w: widget.w, h: widget.h };
    }
    return rects;
  }, []);

  const getOthers = useCallback((): Rect[] => {
    const { widgets, selectedIds, previewRects } = useEditorStore.getState();
    const ids = new Set(selectedIds);
    const others: Rect[] = [];
    for (const widget of widgets) {
      if (ids.has(widget.id) || widget.hidden) continue;
      const preview = previewRects?.[widget.id];
      others.push(preview ?? { x: widget.x, y: widget.y, w: widget.w, h: widget.h });
    }
    return others;
  }, []);

  const { begin } = useDragResize({
    scale: displayScale,
    getStartRects,
    getOthers,
    snapEnabled: () => snapEnabled,
    onPreview: (rects, lines) => useEditorStore.getState().setPreview(rects, lines),
    onCommit: () => useEditorStore.getState().commitPreview(),
  });

  const startPan = (e: ReactPointerEvent<HTMLDivElement>): void => {
    setIsPanning(true);
    const startClient = { x: e.clientX, y: e.clientY };
    const initialPan = { x: useEditorStore.getState().panX, y: useEditorStore.getState().panY };

    const onMove = (ev: PointerEvent): void => {
      const dx = ev.clientX - startClient.x;
      const dy = ev.clientY - startClient.y;
      useEditorStore.getState().setView({
        fitWindow: false,
        scale: displayScale,
        panX: Math.round(initialPan.x + dx),
        panY: Math.round(initialPan.y + dy),
      });
    };

    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setIsPanning(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const onBackgroundPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    // 中键按下 或 空格+左键按下：进入平移模式
    if (e.button === 1 || (e.button === 0 && isSpacePressed)) {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button !== 0) return;
    const start = toLogical({ x: e.clientX, y: e.clientY }, originOf(), displayScale);
    // 空白按下：非 Shift 先取消选中，再进入框选
    if (!e.shiftKey) useEditorStore.getState().select([]);
    setMarquee({ start, current: start });
    const onMove = (ev: PointerEvent): void => {
      const current = toLogical({ x: ev.clientX, y: ev.clientY }, originOf(), displayScale);
      setMarquee((prev) => (prev ? { ...prev, current } : prev));
    };
    const onUp = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const end = toLogical({ x: ev.clientX, y: ev.clientY }, originOf(), displayScale);
      setMarquee(null);
      const rect = {
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        w: Math.abs(end.x - start.x),
        h: Math.abs(end.y - start.y),
      };
      if (rect.w < 3 && rect.h < 3) return;
      useEditorStore.getState().select(marqueeSelect(widgets, rect));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const selectedWidgets = useMemo(() => widgets.filter((w) => selectedSet.has(w.id)), [widgets, selectedSet]);
  const hasLocked = selectedWidgets.some((w) => w.locked);
  const allLocked = selectedWidgets.length > 0 && selectedWidgets.every((w) => w.locked);
  /** 编组可用性：≥2 个选中可编组；选中里存在已编组组件可取消编组 */
  const canGroup = selectedWidgets.length >= 2;
  const hasGroup = selectedWidgets.some((w) => groupIdOf(w) !== undefined);

  const onWidgetContextMenu = useCallback((e: React.MouseEvent, widget: Widget): void => {
    e.preventDefault();
    e.stopPropagation();
    const state = useEditorStore.getState();
    if (!state.selectedIds.includes(widget.id)) {
      state.select([widget.id]);
    }
    setContextMenu({ visible: true, x: e.clientX, y: e.clientY });
  }, []);

  const onCanvasContextMenu = (e: React.MouseEvent): void => {
    e.preventDefault();
    setContextMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const onBodyPointerDown = useCallback(
    (e: ReactPointerEvent<Element>, widget: { id: string; locked: boolean }): void => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const state = useEditorStore.getState();
      // 编组联动：点击组内任一成员整组选中（Shift 加选整组）；双击可单独选中成员（见 onBodyDoubleClick）
      state.select(groupMembersOf(state.widgets, widget.id), e.shiftKey);
      if (!widget.locked) begin('move', e);
    },
    [begin],
  );

  /** 双击组件：编组内深度单选该成员（未编组时行为同单击） */
  const onBodyDoubleClick = useCallback((widget: { id: string }): void => {
    useEditorStore.getState().select([widget.id]);
  }, []);

  const onHandlePointerDown = useCallback(
    (e: ReactPointerEvent<Element>, widget: { id: string; locked: boolean }, handle: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'): void => {
      if (e.button !== 0 || widget.locked) return;
      e.stopPropagation();
      begin(handle, e);
    },
    [begin],
  );

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-sunken"
      style={{
        cursor: isPanning ? 'grabbing' : isSpacePressed ? 'grab' : 'default',
      }}
      onPointerDown={onBackgroundPointerDown}
      onContextMenu={onCanvasContextMenu}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(e) => {
        e.preventDefault();
        // 组合拖入优先：携带组合 id + 包围盒尺寸，落点居中（DOC-04 §3.14）
        const compositeId = e.dataTransfer.getData('application/bi-composite-id');
        if (compositeId) {
          const w = Number(e.dataTransfer.getData('application/bi-composite-w') || 0);
          const h = Number(e.dataTransfer.getData('application/bi-composite-h') || 0);
          const logicalPos = toLogical({ x: e.clientX, y: e.clientY }, originOf(), displayScale);
          void dropComposite(Number(compositeId), {
            x: Math.round(logicalPos.x - (Number.isFinite(w) ? w : 0) / 2),
            y: Math.round(logicalPos.y - (Number.isFinite(h) ? h : 0) / 2),
          });
          return;
        }
        const type = e.dataTransfer.getData('application/bi-widget-type') || e.dataTransfer.getData('text/plain');
        if (type) {
          const logicalPos = toLogical({ x: e.clientX, y: e.clientY }, originOf(), displayScale);
          const def = getWidgetDef(type as WidgetType);
          if (def) {
            const pos = {
              x: Math.round(logicalPos.x - def.size.w / 2),
              y: Math.round(logicalPos.y - def.size.h / 2),
            };
            useEditorStore.getState().addWidget(type as WidgetType, pos);
          }
        }
      }}
    >
      <div
        className="absolute"
        /* 画布内部走大屏内容态（DOC-05 §14.4）：widgets 的 --screen-* token 靠它生效。
           设计器外壳（工具栏/面板/本层之外的选中框）仍随后台主题。 */
        data-screen-theme={theme}
        style={{
          left: origin.x,
          top: origin.y,
          width: W,
          height: H,
          transform: `scale(${displayScale})`,
          transformOrigin: 'top left',
          background: screen?.bgColor || '#0b1a33',
          backgroundImage: screen?.bgImage ? `url(${screen.bgImage})` : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          boxShadow: '0 8px 40px rgba(0,0,0,0.45)',
        }}
      >
        {/* 网格辅助线独立图层：与背景图共存（backgroundImage 属性会被彼此覆盖，不能挂在同一容器上） */}
        {showGrid && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage: `linear-gradient(to right, rgba(77,208,225,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(77,208,225,0.12) 1px, transparent 1px)`,
              backgroundSize: `${GRID * displayScale}px ${GRID * displayScale}px`,
            }}
          />
        )}
        {widgets.map((widget) => {
          if (widget.hidden) return null;
          const preview = previewRects?.[widget.id];
          const effective = preview ? { ...widget, ...preview } : widget;
          return (
            <WidgetFrame
              key={widget.id}
              widget={effective}
              theme={theme}
              selected={selectedSet.has(widget.id)}
              onBodyPointerDown={onBodyPointerDown}
              onBodyDoubleClick={onBodyDoubleClick}
              onHandlePointerDown={onHandlePointerDown}
              onContextMenu={onWidgetContextMenu}
            />
          );
        })}

        {/* 吸附参考线（§6.3：立即出现，不渐隐） */}
        {guideLines.map((line, i) => (
          <span
            key={`${line.axis}-${line.pos}-${String(i)}`}
            className="absolute bg-danger-solid"
            style={
              line.axis === 'v'
                ? { left: line.pos, top: 0, width: 1, height: H }
                : { top: line.pos, left: 0, height: 1, width: W }
            }
          />
        ))}

        {/* 框选矩形 */}
        {marquee ? (
          <span
            className="absolute border border-dashed"
            style={{
              left: Math.min(marquee.start.x, marquee.current.x),
              top: Math.min(marquee.start.y, marquee.current.y),
              width: Math.abs(marquee.current.x - marquee.start.x),
              height: Math.abs(marquee.current.y - marquee.start.y),
              borderColor: 'rgba(77,208,225,0.9)',
              background: 'rgba(77,208,225,0.08)',
            }}
          />
        ) : null}
      </div>

      {/* 右键上下文菜单浮层 */}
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
