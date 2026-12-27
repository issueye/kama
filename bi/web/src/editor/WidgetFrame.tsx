/**
 * 组件外框（DOC-03 §6.2 WidgetFrame）：选中环、8 缩放手柄、hover 高亮、锁定态。
 * 设计态里组件内容不可交互（pointer-events-none），指针事件统一由外框接管。
 * memo 化：props 全为原始值或稳定引用（回调由 Canvas 侧 useCallback 固定），
 * 拖一个组件时其余组件跳过重渲染，避免整屏 ECharts 重复 setOption。
 * hover 虚线走 CSS :hover（group-hover 变体），不再经全局 store 触发重渲染。
 */
import { memo, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from 'chestnut';
import { WidgetRenderer } from '@/widgets/render/WidgetRenderer';
import type { Widget } from '@/types/widget';
import type { ResizeHandle } from './useDragResize';

const HANDLES: Array<{ handle: ResizeHandle; style: React.CSSProperties; cursor: string }> = [
  { handle: 'nw', style: { left: -4, top: -4 }, cursor: 'nwse-resize' },
  { handle: 'n', style: { left: '50%', top: -4, marginLeft: -4 }, cursor: 'ns-resize' },
  { handle: 'ne', style: { right: -4, top: -4 }, cursor: 'nesw-resize' },
  { handle: 'e', style: { right: -4, top: '50%', marginTop: -4 }, cursor: 'ew-resize' },
  { handle: 'se', style: { right: -4, bottom: -4 }, cursor: 'nwse-resize' },
  { handle: 's', style: { left: '50%', bottom: -4, marginLeft: -4 }, cursor: 'ns-resize' },
  { handle: 'sw', style: { left: -4, bottom: -4 }, cursor: 'nesw-resize' },
  { handle: 'w', style: { left: -4, top: '50%', marginTop: -4 }, cursor: 'ew-resize' },
];

export interface WidgetFrameProps {
  widget: Widget;
  /** 屏级主题（决定组件内取色） */
  theme: 'dark' | 'light';
  selected: boolean;
  onBodyPointerDown: (e: ReactPointerEvent<Element>, widget: Widget) => void;
  /** 双击组件体（编组内深度单选成员） */
  onBodyDoubleClick?: (widget: Widget) => void;
  onHandlePointerDown: (e: ReactPointerEvent<Element>, widget: Widget, handle: ResizeHandle) => void;
  onContextMenu?: (e: React.MouseEvent, widget: Widget) => void;
}

function WidgetFrameImpl({
  widget,
  theme,
  selected,
  onBodyPointerDown,
  onBodyDoubleClick,
  onHandlePointerDown,
  onContextMenu,
}: WidgetFrameProps) {
  const { t } = useTranslation('editor');
  const accent = '#4dd0e1';
  return (
    <div
      data-widget-id={widget.id}
      onPointerDown={(e) => onBodyPointerDown(e, widget)}
      onDoubleClick={onBodyDoubleClick ? () => onBodyDoubleClick(widget) : undefined}
      onContextMenu={(e) => onContextMenu?.(e, widget)}
      className={`absolute ${selected ? '' : 'hover:outline-1 hover:outline-dashed hover:outline-[color:rgba(77,208,225,0.7)]'}`}
      style={{
        left: widget.x,
        top: widget.y,
        width: widget.w,
        height: widget.h,
        zIndex: widget.z + 1,
        cursor: widget.locked ? 'default' : 'move',
        outline: selected ? `1.5px solid ${accent}` : undefined,
        outlineOffset: 1,
        transform: widget.option?.style?.rotate ? `rotate(${widget.option.style.rotate}deg)` : undefined,
        transformOrigin: 'center center',
      }}
    >
      {/* 内容层：设计态禁交互，避免 ECharts 吞掉拖拽事件 */}
      <div
        className={`pointer-events-none h-full w-full overflow-hidden select-none ${
          widget.option?.visible === false ? 'opacity-70 border border-dashed border-amber-500/40' : ''
        }`}
      >
        <WidgetRenderer widget={widget} theme={theme} />
      </div>

      {/* 默认隐藏角标提示 */}
      {widget.option?.visible === false && (
        <span
          className="absolute right-0 bottom-0 z-20 flex items-center gap-0.5 rounded-tl bg-amber-950/90 px-1 py-0.5 text-[9px] font-medium text-amber-300 border-l border-t border-amber-500/40"
          title={t('editor.frame.hiddenTitle')}
        >
          {t('editor.frame.hiddenBadge')}
        </span>
      )}

      {/* 绑定事件状态闪电角标 */}
      {(widget.option?.events?.length ?? 0) > 0 && (
        <span
          className="absolute left-0 top-0 z-20 flex size-4 items-center justify-center rounded-br bg-brand text-on-solid"
          title={t('editor.frame.eventsTitle', { count: widget.option?.events?.length ?? 0 })}
        >
          <Icon name="link" size={10} />
        </span>
      )}

      {selected && !widget.locked
        ? HANDLES.map((h) => (
            <span
              key={h.handle}
              onPointerDown={(e) => onHandlePointerDown(e, widget, h.handle)}
              className="absolute z-10 size-2 rounded-[1px] border border-white bg-[color:var(--screen-accent,#4dd0e1)]"
              style={{ ...h.style, cursor: h.cursor }}
            />
          ))
        : null}
      {selected && widget.locked ? (
        <span className="absolute right-0 top-0 flex h-4 w-4 items-center justify-center bg-mask text-10 text-ink-inv" title={t('editor.frame.lockedTitle')}>
          L
        </span>
      ) : null}
    </div>
  );
}

export const WidgetFrame = memo(WidgetFrameImpl);
