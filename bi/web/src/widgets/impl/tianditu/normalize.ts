/**
 * tianditu option 归一化（M58 分组契约）：输出恒为分组形态（base/center/interaction/scatter/flight），
 * 输入兼容历史扁平键与新分组两种形态；非法/缺省值回落默认并钳制。
 * 纯函数、零 leaflet 依赖，可独立单测。
 */
import type { TiandituWidgetOption } from '@/types/widget';

const LAYER_TYPES = ['vec', 'img', 'ter'];
const FILTER_THEMES = ['dark-tech', 'aurora', 'blue-matrix', 'black-gold', 'gray', 'satellite', 'normal'];

const str = (v: unknown, dflt: string): string => (typeof v === 'string' && v ? v : dflt);
const bool = (v: unknown, dflt: boolean): boolean => (typeof v === 'boolean' ? v : dflt);
const num = (v: unknown, dflt: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : dflt;
};
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

export function normalizeTiandituOption(raw: unknown): TiandituWidgetOption {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const base = (o.base && typeof o.base === 'object' ? o.base : {}) as Record<string, any>;
  const center = (o.center && typeof o.center === 'object' ? o.center : {}) as Record<string, any>;
  const interaction = (o.interaction && typeof o.interaction === 'object' ? o.interaction : {}) as Record<string, any>;
  const scatter = (o.scatter && typeof o.scatter === 'object' ? o.scatter : {}) as Record<string, any>;
  const flight = (o.flight && typeof o.flight === 'object' ? o.flight : {}) as Record<string, any>;

  const layerType = base.layerType ?? o.layerType;
  const filterTheme = base.filterTheme ?? o.filterTheme;

  return {
    base: {
      layerType: (LAYER_TYPES.includes(layerType) ? layerType : 'vec') as TiandituWidgetOption['base']['layerType'],
      filterTheme: (FILTER_THEMES.includes(filterTheme)
        ? filterTheme
        : 'dark-tech') as TiandituWidgetOption['base']['filterTheme'],
      showAnnotation: bool(base.showAnnotation ?? o.showAnnotation, true),
    },
    center: {
      ...(typeof (center.locationPreset ?? o.locationPreset) === 'string' && center.locationPreset
        ? { locationPreset: center.locationPreset }
        : (typeof o.locationPreset === 'string' && o.locationPreset ? { locationPreset: o.locationPreset } : {})),
      centerLng: clamp(num(center.centerLng ?? o.centerLng, 108.9), -180, 180),
      centerLat: clamp(num(center.centerLat ?? o.centerLat, 34.2), -85, 85),
      zoom: clamp(Math.round(num(center.zoom ?? o.zoom, 4)), 1, 18),
    },
    interaction: {
      draggable: bool(interaction.draggable ?? o.draggable, true),
      zoomable: bool(interaction.zoomable ?? o.zoomable, true),
    },
    scatter: {
      show: bool(scatter.show, true),
      pointColor: str(scatter.pointColor, '#00f2fe'),
      rippleColor: str(scatter.rippleColor, '#4facfe'),
      showRipple: bool(scatter.showRipple, true),
      minSize: clamp(Math.round(num(scatter.minSize, 10)), 2, 60),
      maxSize: clamp(Math.round(num(scatter.maxSize, 26)), 4, 120),
      showLabel: bool(scatter.showLabel, true),
      showTooltip: bool(scatter.showTooltip, true),
    },
    flight: {
      show: bool(flight.show, true),
      lineColor: str(flight.lineColor, 'rgba(0, 242, 254, 0.4)'),
      lineWidth: clamp(Math.round(num(flight.lineWidth, 2)), 1, 10),
    },
  };
}
