/**
 * 组件渲染器：解析数据来源（dataset → 取数缓存 + 适配器；static → 结构转换），
 * 把 specifics 交给各组件的 Render；标题条与样式段由 WidgetFrame 承担。
 * 数据转换与容器样式 useMemo：两者都会作为 props 传给下游图表，
 * 每次渲染重建会让图表的 option memo 连带失效。
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import { entryToResult, useWidgetEntry } from '@/hooks/useWidgetData';
import type { StaticValue, Widget } from '@/types/widget';
import { normalizeAnimation, playEntrance } from '../animation';
import { staticToChartData, toChartData } from '../adapters/toChartData';
import { getWidgetDef } from '../registry';

export function WidgetRenderer({ widget, theme }: { widget: Widget; theme: 'dark' | 'light' }) {
  const def = getWidgetDef(widget.type);
  const { entry } = useWidgetEntry(widget);
  const { result, loading, error } = entryToResult(entry);

  // 统一入场动效（M32）：仅挂载与显式重播（replayToken 自增）时播放，
  // 配置微调不重复触发；非可视组件不参与。
  // 播放键是 option.entrance（面板「动效」段写入的唯一真值），
  // 不得回读 option.animation——该键是 border/decoration 的旧私有装饰动效，语义不同。
  const animRef = useRef<HTMLDivElement>(null);
  const animation = normalizeAnimation(widget.option.entrance);
  useLayoutEffect(() => {
    const el = animRef.current;
    if (!el || def.isVisual === false) return;
    playEntrance(el, animation);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animation.replayToken]);

  const isDataset = widget.dataConfig.kind === 'dataset';
  const mapping = widget.dataConfig.mapping;
  const staticValue = isDataset ? undefined : (widget.dataConfig.value as StaticValue);
  const data: ChartDataLike = useMemo(() => {
    if (isDataset) {
      return result ? toChartData(result, widget.type, mapping ?? {}) : { kind: 'none' };
    }
    // text / decor 等组件直接消费原始 value，其余形态经同构转换（mapping 按静态载荷路径取值）
    return staticToChartData(staticValue as StaticValue, mapping ?? {});
  }, [isDataset, result, widget.type, mapping, staticValue]);

  const title = widget.option.title;
  const style = widget.option.style;

  const containerStyle: React.CSSProperties = useMemo(
    () => ({
      fontFamily: style?.fontFamily,
      fontSize: style?.fontSize ? `${style.fontSize}px` : undefined,
      color: style?.textColor,
      fontWeight: style?.fontWeight,
      backgroundColor: style?.bgColor && style.bgColor !== 'transparent' ? style.bgColor : undefined,
      borderRadius: style?.borderRadius ? `${style.borderRadius}px` : undefined,
      opacity: typeof style?.opacity === 'number' ? style.opacity : 1,
      border: style?.borderWidth ? `${style.borderWidth}px solid ${style.borderColor || '#4dd0e1'}` : undefined,
      padding: style?.padding ? `${style.padding}px` : undefined,
    }),
    [style],
  );

  return (
    <div className="flex h-full w-full flex-col overflow-hidden" style={containerStyle}>
      {/* 通用标题条：ownTitle 组件（如 ranking）自带标题系统，跳过避免同键双渲染 */}
      {!def.ownTitle && title?.show && title.text ? (
        <div
          className="shrink-0 px-2 py-1 truncate font-medium select-none"
          style={{
            color: title.color || (theme === 'light' ? '#243342' : '#e6edf7'),
            fontSize: title.fontSize ? `${title.fontSize}px` : '14px',
          }}
        >
          {title.text}
        </div>
      ) : null}
      <div ref={animRef} className="min-h-0 flex-1 relative w-full h-full">
        <def.Render widget={widget} data={data} loading={loading} error={error} result={result ?? undefined} theme={theme} />
      </div>
    </div>
  );
}

type ChartDataLike = import('../types').ChartData;
