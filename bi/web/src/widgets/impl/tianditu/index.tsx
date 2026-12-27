import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Field } from 'chestnut';
import { NumberInput } from 'chestnut';
import { Select } from 'chestnut';
import { Switch } from 'chestnut';
import { Icon } from 'chestnut';
import { getTiandituConfig } from '@/api/map';
import { dispatchWidgetEvent } from '@/hooks/useWidgetEvents';
import type { TiandituFilterTheme, TiandituLayerType, TiandituWidgetOption } from '@/types/widget';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '@/widgets/types';
import { ColorInput } from 'chestnut';

const DEFAULT_TOKEN = '8a1e2f759600e236a2222272e023b477';

import { escapeHtml } from './html';
import { normalizeTiandituOption } from './normalize';

const LAYER_OPTIONS = [
  { label: '矢量底图 (Vector)', value: 'vec' },
  { label: '影像底图 (Satellite)', value: 'img' },
  { label: '地形底图 (Terrain)', value: 'ter' },
];

const FILTER_OPTIONS: Array<{ label: string; value: TiandituFilterTheme }> = [
  { label: '深色科技 (Dark Tech)', value: 'dark-tech' },
  { label: '暗夜极光 (Aurora)', value: 'aurora' },
  { label: '深蓝矩阵 (Blue Matrix)', value: 'blue-matrix' },
  { label: '黑金科技 (Black Gold)', value: 'black-gold' },
  { label: '极简冷灰 (Cool Gray)', value: 'gray' },
  { label: '卫星原色 (Satellite)', value: 'satellite' },
  { label: '自然原色 (Normal)', value: 'normal' },
];

export interface PresetLocation {
  label: string;
  value: string;
  lng: number;
  lat: number;
  zoom: number;
}

export const PRESET_LOCATIONS: PresetLocation[] = [
  { label: '全国总览 (China)', value: 'china', lng: 108.9, lat: 34.2, zoom: 4 },
  { label: '北京市 (Beijing)', value: 'beijing', lng: 116.4074, lat: 39.9042, zoom: 10 },
  { label: '上海市 (Shanghai)', value: 'shanghai', lng: 121.4737, lat: 31.2304, zoom: 10 },
  { label: '广州市 (Guangzhou)', value: 'guangzhou', lng: 113.2644, lat: 23.1291, zoom: 10 },
  { label: '深圳市 (Shenzhen)', value: 'shenzhen', lng: 114.0579, lat: 22.5431, zoom: 10 },
  { label: '杭州市 (Hangzhou)', value: 'hangzhou', lng: 120.1551, lat: 30.2741, zoom: 10 },
  { label: '南京市 (Nanjing)', value: 'nanjing', lng: 118.7969, lat: 32.0603, zoom: 10 },
  { label: '苏州市 (Suzhou)', value: 'suzhou', lng: 120.5853, lat: 31.299, zoom: 10 },
  { label: '成都市 (Chengdu)', value: 'chengdu', lng: 104.0665, lat: 30.5723, zoom: 10 },
  { label: '重庆市 (Chongqing)', value: 'chongqing', lng: 106.5516, lat: 29.563, zoom: 10 },
  { label: '武汉市 (Wuhan)', value: 'wuhan', lng: 114.3055, lat: 30.5928, zoom: 10 },
  { label: '西安市 (Xi\'an)', value: 'xian', lng: 108.9398, lat: 34.3416, zoom: 10 },
  { label: '长沙市 (Changsha)', value: 'changsha', lng: 112.9388, lat: 28.2282, zoom: 10 },
  { label: '郑州市 (Zhengzhou)', value: 'zhengzhou', lng: 113.6254, lat: 34.7466, zoom: 10 },
  { label: '天津市 (Tianjin)', value: 'tianjin', lng: 117.2008, lat: 39.0842, zoom: 10 },
  { label: '合肥市 (Hefei)', value: 'hefei', lng: 117.2272, lat: 31.8206, zoom: 10 },
  { label: '福州市 (Fuzhou)', value: 'fuzhou', lng: 119.2965, lat: 26.0745, zoom: 10 },
  { label: '厦门市 (Xiamen)', value: 'xiamen', lng: 118.0894, lat: 24.4798, zoom: 11 },
  { label: '济南市 (Jinan)', value: 'jinan', lng: 117.1205, lat: 36.6512, zoom: 10 },
  { label: '青岛市 (Qingdao)', value: 'qingdao', lng: 120.3826, lat: 36.0671, zoom: 10 },
  { label: '昆明市 (Kunming)', value: 'kunming', lng: 102.8329, lat: 24.8801, zoom: 10 },
  { label: '贵阳市 (Guiyang)', value: 'guiyang', lng: 106.6302, lat: 26.6477, zoom: 10 },
  { label: '沈阳市 (Shenyang)', value: 'shenyang', lng: 123.4315, lat: 41.8057, zoom: 10 },
  { label: '大连市 (Dalian)', value: 'dalian', lng: 121.6147, lat: 38.914, zoom: 10 },
  { label: '哈尔滨 (Harbin)', value: 'harbin', lng: 126.535, lat: 45.8038, zoom: 10 },
  { label: '长春市 (Changchun)', value: 'changchun', lng: 125.3235, lat: 43.8171, zoom: 10 },
  { label: '南宁市 (Nanning)', value: 'nanning', lng: 108.3661, lat: 22.8172, zoom: 10 },
  { label: '海口市 (Haikou)', value: 'haikou', lng: 110.3312, lat: 20.0319, zoom: 11 },
  { label: '兰州市 (Lanzhou)', value: 'lanzhou', lng: 103.8343, lat: 36.0611, zoom: 10 },
  { label: '乌鲁木齐 (Urumqi)', value: 'urumqi', lng: 87.6168, lat: 43.8256, zoom: 10 },
  { label: '拉萨市 (Lhasa)', value: 'lhasa', lng: 91.1721, lat: 29.6525, zoom: 11 },
  { label: '银川市 (Yinchuan)', value: 'yinchuan', lng: 106.2309, lat: 38.4872, zoom: 10 },
  { label: '西宁市 (Xining)', value: 'xining', lng: 101.7782, lat: 36.6171, zoom: 10 },
  { label: '呼和浩特 (Hohhot)', value: 'hohhot', lng: 111.7492, lat: 40.8426, zoom: 10 },
  { label: '香港 (Hong Kong)', value: 'hongkong', lng: 114.1694, lat: 22.3193, zoom: 11 },
  { label: '澳门 (Macau)', value: 'macau', lng: 113.5439, lat: 22.1987, zoom: 12 },
  { label: '自定义坐标 (Custom)', value: 'custom', lng: 108.9, lat: 34.2, zoom: 4 },
];

const FILTER_STYLES: Record<TiandituFilterTheme, string> = {
  'dark-tech': 'invert(100%) hue-rotate(180deg) brightness(85%) contrast(125%) saturate(140%)',
  aurora: 'invert(95%) hue-rotate(130deg) brightness(75%) contrast(150%)',
  'blue-matrix': 'invert(100%) sepia(100%) hue-rotate(190deg) brightness(80%) contrast(135%)',
  'black-gold': 'invert(100%) sepia(90%) hue-rotate(10deg) brightness(70%) contrast(140%)',
  gray: 'grayscale(100%) invert(90%) contrast(120%)',
  satellite: 'brightness(85%) contrast(120%) saturate(110%)',
  normal: 'none',
};

function getTileUrls(layerType: TiandituLayerType, token: string) {
  const tk = token || DEFAULT_TOKEN;
  let baseLayer = 'vec_w';
  let annoLayer = 'cva_w';

  if (layerType === 'img') {
    baseLayer = 'img_w';
    annoLayer = 'cia_w';
  } else if (layerType === 'ter') {
    baseLayer = 'ter_w';
    annoLayer = 'cta_w';
  }

  return {
    base: `https://t{s}.tianditu.gov.cn/${baseLayer}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${baseLayer.replace('_w', '')}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${tk}`,
    anno: `https://t{s}.tianditu.gov.cn/${annoLayer}/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${annoLayer.replace('_w', '')}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${tk}`,
  };
}

function Render({ widget, data }: WidgetRenderProps) {
  const { t } = useTranslation('widgets');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const annoLayerRef = useRef<L.TileLayer | null>(null);
  const markerGroupRef = useRef<L.LayerGroup | null>(null);
  const polylineGroupRef = useRef<L.LayerGroup | null>(null);
  // 事件派发用 ref：避免地图 click 闭包捕获首次渲染的旧 widget（option.events 编辑后失效）
  const widgetRef = useRef(widget);
  widgetRef.current = widget;

  const [sysToken, setSysToken] = useState<string>(DEFAULT_TOKEN);
  const [tileErrorCount, setTileErrorCount] = useState<number>(0);
  const opt = normalizeTiandituOption(widget.option);

  const { layerType, filterTheme, showAnnotation } = opt.base;
  const { centerLng, centerLat, zoom } = opt.center;
  const { draggable, zoomable } = opt.interaction;

  // 异步加载全局系统设置中的天地图默认 Token
  useEffect(() => {
    let active = true;
    getTiandituConfig({ silent: true })
      .then((cfg) => {
        if (active && cfg?.defaultToken) {
          setSysToken(cfg.defaultToken);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // 初始化 Leaflet 地图实例
  useEffect(() => {
    if (!containerRef.current) return;

    const map = L.map(containerRef.current, {
      center: [centerLat, centerLng],
      zoom,
      attributionControl: false,
      zoomControl: false,
      dragging: draggable,
      scrollWheelZoom: zoomable,
      doubleClickZoom: zoomable,
      fadeAnimation: true,
    });

    const markerGroup = L.layerGroup().addTo(map);
    const polylineGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    markerGroupRef.current = markerGroup;
    polylineGroupRef.current = polylineGroup;

    map.on('click', (e) => {
      dispatchWidgetEvent(widgetRef.current, 'click', {
        lng: e.latlng.lng,
        lat: e.latlng.lat,
      });
    });

    const timer1 = setTimeout(() => map.invalidateSize({ pan: false }), 50);
    const timer2 = setTimeout(() => map.invalidateSize({ pan: false }), 300);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // 监听容器 ResizeObserver，实时响应设计器拖拽与画布缩放
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !window.ResizeObserver) return;

    const observer = new ResizeObserver(() => {
      if (mapRef.current) {
        mapRef.current.invalidateSize({ pan: false });
      }
    });

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  // 更新中心点与缩放级别
  useEffect(() => {
    if (!mapRef.current) return;
    mapRef.current.setView([centerLat, centerLng], zoom, { animate: false });
  }, [centerLat, centerLng, zoom]);

  // 更新交互开关
  useEffect(() => {
    if (!mapRef.current) return;
    if (draggable) mapRef.current.dragging.enable();
    else mapRef.current.dragging.disable();

    if (zoomable) mapRef.current.scrollWheelZoom.enable();
    else mapRef.current.scrollWheelZoom.disable();
  }, [draggable, zoomable]);

  // 更新瓦片底图（使用系统全局配置的 Token）
  useEffect(() => {
    if (!mapRef.current) return;
    const map = mapRef.current;
    const urls = getTileUrls(layerType, sysToken);
    setTileErrorCount(0);

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }
    if (annoLayerRef.current) {
      map.removeLayer(annoLayerRef.current);
      annoLayerRef.current = null;
    }

    const base = L.tileLayer(urls.base, {
      subdomains: ['0', '1', '2', '3', '4', '5', '6', '7'],
      maxZoom: 18,
      minZoom: 1,
      className: 'tianditu-tile-layer',
    });

    base.on('tileerror', () => {
      setTileErrorCount((c) => c + 1);
    });

    base.addTo(map);
    baseLayerRef.current = base;

    if (showAnnotation) {
      const anno = L.tileLayer(urls.anno, {
        subdomains: ['0', '1', '2', '3', '4', '5', '6', '7'],
        maxZoom: 18,
        minZoom: 1,
        className: 'tianditu-tile-layer',
      });
      anno.addTo(map);
      annoLayerRef.current = anno;
    }
  }, [layerType, sysToken, showAnnotation]);

  // 渲染散点与飞线覆盖层（不受 GPU 滤镜影响）
  useEffect(() => {
    if (!markerGroupRef.current || !polylineGroupRef.current) return;
    const markerGroup = markerGroupRef.current;
    const polylineGroup = polylineGroupRef.current;

    markerGroup.clearLayers();
    polylineGroup.clearLayers();

    if (data.kind !== 'map') return;

    // 渲染散点
    if (opt.scatter.show !== false && data.points && data.points.length > 0) {
      const values = data.points.map((p) => p.value ?? 0).filter((v) => v > 0);
      const minVal = values.length > 0 ? Math.min(...values) : 0;
      const maxVal = values.length > 0 ? Math.max(...values) : 100;

      data.points.forEach((point) => {
        if (!point.lng || !point.lat) return;

        const val = point.value ?? minVal;
        const ratio = maxVal > minVal ? (val - minVal) / (maxVal - minVal) : 0.5;
        const size = Math.round(opt.scatter.minSize + ratio * (opt.scatter.maxSize - opt.scatter.minSize));

        // 动态值（数据集内容）进 innerHTML 前必须转义，防 HTML/脚本注入
        const name = escapeHtml(point.name);
        const rippleColor = escapeHtml(opt.scatter.rippleColor);
        const pointColor = escapeHtml(opt.scatter.pointColor);

        const html = `
          <div class="relative flex items-center justify-center cursor-pointer group" style="width: ${size * 2}px; height: ${size * 2}px;">
            ${
              opt.scatter.showRipple !== false
                ? `<span class="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping" style="background-color: ${rippleColor};"></span>`
                : ''
            }
            <span class="relative inline-flex rounded-full shadow-lg border border-white/40" style="width: ${size}px; height: ${size}px; background-color: ${pointColor}; box-shadow: 0 0 12px ${pointColor};"></span>
            ${
              opt.scatter.showLabel !== false && point.name
                ? `<span class="absolute -bottom-5 whitespace-nowrap px-1.5 py-0.5 text-11 font-medium text-white rounded bg-black/80 border border-white/20 pointer-events-none">${name}</span>`
                : ''
            }
          </div>
        `;

        const icon = L.divIcon({
          html,
          className: 'leaflet-data-marker',
          iconSize: [size * 2, size * 2],
          iconAnchor: [size, size],
        });

        const marker = L.marker([point.lat, point.lng], { icon });

        if (opt.scatter.showTooltip !== false) {
          marker.bindTooltip(
            `<div class="text-xs p-1 bg-surface text-ink rounded shadow">
              <div class="font-bold text-ink">${name}</div>
              ${point.value !== undefined ? `<div class="text-brand">数值: ${escapeHtml(point.value.toLocaleString())}</div>` : ''}
              <div class="text-ink-3">坐标: ${point.lng.toFixed(2)}, ${point.lat.toFixed(2)}</div>
            </div>`,
            { direction: 'top', offset: [0, -size], className: 'tianditu-custom-tooltip' },
          );
        }

        marker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          dispatchWidgetEvent(widgetRef.current, 'markerClick', {
            name: point.name,
            lng: point.lng,
            lat: point.lat,
            value: point.value,
            ...point.extra,
          });
        });

        marker.addTo(markerGroup);
      });
    }

    // 渲染飞线
    if (opt.flight.show !== false && data.lines && data.lines.length > 0) {
      data.lines.forEach((line) => {
        if (!line.fromLng || !line.fromLat || !line.toLng || !line.toLat) return;

        const poly = L.polyline(
          [
            [line.fromLat, line.fromLng],
            [line.toLat, line.toLng],
          ],
          {
            color: opt.flight.lineColor,
            weight: opt.flight.lineWidth,
            opacity: 0.8,
            dashArray: '6, 6',
          },
        );
        poly.addTo(polylineGroup);
      });
    }
  }, [data, opt.scatter, opt.flight, widget.id]);

  const filterStyle = FILTER_STYLES[filterTheme] || 'none';

  return (
    <div className="relative size-full overflow-hidden rounded-sm bg-[color:rgb(var(--screen-bg-from,11_18_32))]">
      {/* 全局注入局部 CSS：仅对瓦片层应用滤镜，强制 Leaflet 容器背景透明 */}
      <style>{`
        .tianditu-map-root.leaflet-container {
          background-color: transparent !important;
          background: transparent !important;
        }
        .tianditu-map-root .leaflet-tile-pane {
          filter: ${filterStyle};
        }
        .tianditu-map-root .leaflet-marker-pane,
        .tianditu-map-root .leaflet-overlay-pane,
        .tianditu-map-root .leaflet-popup-pane,
        .tianditu-map-root .leaflet-tooltip-pane {
          filter: none !important;
        }
        .tianditu-grid-bg {
          background-image: 
            linear-gradient(rgba(0, 242, 254, 0.05) 1px, transparent 1px),
            linear-gradient(90deg, rgba(0, 242, 254, 0.05) 1px, transparent 1px);
          background-size: 32px 32px;
        }
      `}</style>

      {/* 科技大屏深色经纬网格背景衬底 */}
      <div className="absolute inset-0 tianditu-grid-bg pointer-events-none" />

      {/* Leaflet 地图主容器 */}
      <div ref={containerRef} className="tianditu-map-root size-full z-10" />

      {/* 瓦片加载受阻提示 */}
      {tileErrorCount > 4 ? (
        <div className="pointer-events-none absolute right-2 top-2 z-20 flex items-center gap-1.5 rounded-sm border border-[color:rgb(var(--screen-palette-3,251_191_119)_/_0.3)] bg-black/70 px-2.5 py-1 text-11 text-[color:rgb(var(--screen-palette-3,251_191_119))]">
          <Icon name="warning" size={12} />
          <span>{t('tianditu.render.tileError')}</span>
        </div>
      ) : null}
    </div>
  );
}

function Config({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt = normalizeTiandituOption(widget.option);

  const patchOption = (patch: Partial<TiandituWidgetOption>) => {
    onChange({
      ...widget.option,
      ...patch,
    });
  };

  // 分组对象更新 helper：收敛散点/飞线字面量，新增键只需改这里（M54）
  const patchScatter = (p: Partial<NonNullable<TiandituWidgetOption['scatter']>>) =>
    patchOption({
      scatter: {
        show: true,
        pointColor: opt.scatter?.pointColor ?? '#00f2fe',
        rippleColor: opt.scatter?.rippleColor ?? '#4facfe',
        showRipple: opt.scatter?.showRipple !== false,
        minSize: opt.scatter?.minSize ?? 10,
        maxSize: opt.scatter?.maxSize ?? 26,
        showLabel: opt.scatter?.showLabel !== false,
        showTooltip: opt.scatter?.showTooltip !== false,
        ...p,
      },
    });

  const patchFlight = (p: Partial<NonNullable<TiandituWidgetOption['flight']>>) =>
    patchOption({
      flight: {
        show: true,
        lineColor: opt.flight?.lineColor ?? 'rgba(0, 242, 254, 0.4)',
        lineWidth: opt.flight?.lineWidth ?? 2,
        ...p,
      },
    });

  const patchBase = (p: Partial<TiandituWidgetOption['base']>) =>
    patchOption({ base: { ...opt.base, ...p } });

  const patchCenter = (p: Partial<TiandituWidgetOption['center']>) =>
    patchOption({ center: { ...opt.center, ...p } });

  const patchInteraction = (p: Partial<TiandituWidgetOption['interaction']>) =>
    patchOption({ interaction: { ...opt.interaction, ...p } });

  const handleSelectPreset = (presetVal: string) => {
    const found = PRESET_LOCATIONS.find((p) => p.value === presetVal);
    if (found && found.value !== 'custom') {
      patchCenter({ locationPreset: found.value, centerLng: found.lng, centerLat: found.lat, zoom: found.zoom });
    } else {
      patchCenter({ locationPreset: 'custom' });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. 天地图与底图设置 */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-ink-2 whitespace-nowrap">{t('tianditu.config.baseSection')}</p>
        </div>

        <Field label={t('tianditu.config.layer')}>
          <Select
            options={LAYER_OPTIONS.map((o) => ({ value: o.value, label: t(`tianditu.layer.${o.value}`) }))}
            value={opt.base.layerType}
            onChange={(v) => patchBase({ layerType: v as TiandituLayerType })}
          />
        </Field>

        <Field label={t('tianditu.config.filter')}>
          <Select
            options={FILTER_OPTIONS.map((o) => ({ value: o.value, label: t(`tianditu.filter.${o.value}`) }))}
            value={opt.base.filterTheme}
            onChange={(v) => patchBase({ filterTheme: v as TiandituFilterTheme })}
          />
        </Field>

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-ink-2 whitespace-nowrap">{t('tianditu.config.annotation')}</span>
          <Switch
            size="sm"
            checked={opt.base.showAnnotation}
            onChange={(checked) => patchBase({ showAnnotation: checked })}
          />
        </div>

        <div className="rounded bg-canvas/70 p-2 border border-line/60 text-[11px] text-ink-3 flex items-center gap-1.5">
          <Icon name="info" size={13} className="text-ink-brand shrink-0" />
          <span>{t('tianditu.config.tokenHint')}</span>
        </div>
      </section>

      {/* 2. 初始中心点与级别 */}
      <section className="flex flex-col gap-2.5">
        <p className="text-xs font-semibold text-ink-2 whitespace-nowrap">{t('tianditu.config.centerSection')}</p>

        <Field label={t('tianditu.config.presetLocation')} hint={t('tianditu.config.presetHint')}>
          <Select
            options={PRESET_LOCATIONS.map((p) => ({ label: t(`tianditu.city.${p.value}`), value: p.value }))}
            value={opt.center.locationPreset ?? 'china'}
            onChange={(v) => handleSelectPreset(v)}
          />
        </Field>

        <Field label={t('tianditu.config.centerLng')}>
          <NumberInput
            size="sm"
            value={opt.center.centerLng}
            onChange={(v) => patchCenter({ centerLng: v ?? 108.9, locationPreset: 'custom' })}
          />
        </Field>

        <Field label={t('tianditu.config.centerLat')}>
          <NumberInput
            size="sm"
            value={opt.center.centerLat}
            onChange={(v) => patchCenter({ centerLat: v ?? 34.2, locationPreset: 'custom' })}
          />
        </Field>

        <Field label={t('tianditu.config.zoom')}>
          <NumberInput
            size="sm"
            min={1}
            max={18}
            value={opt.center.zoom}
            onChange={(v) => patchCenter({ zoom: v ?? 4, locationPreset: 'custom' })}
          />
        </Field>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-xs text-ink-2 whitespace-nowrap">{t('tianditu.config.draggable')}</span>
          <Switch
            size="sm"
            checked={opt.interaction.draggable}
            onChange={(checked) => patchInteraction({ draggable: checked })}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-ink-2 whitespace-nowrap">{t('tianditu.config.zoomable')}</span>
          <Switch
            size="sm"
            checked={opt.interaction.zoomable}
            onChange={(checked) => patchInteraction({ zoomable: checked })}
          />
        </div>
      </section>

      {/* 3. 散点图层配置 */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-ink whitespace-nowrap">{t('tianditu.config.scatterSection')}</span>
          <Switch
            size="sm"
            checked={opt.scatter?.show !== false}
            onChange={(checked) => patchScatter({ show: checked })}
          />
        </div>

        {opt.scatter?.show !== false ? (
          <div className="flex flex-col gap-2 pt-1">
            <Field label={t('tianditu.config.pointColor')}>
              <ColorInput
                              aria-label={t('tianditu.config.pointColor')}
                              value={opt.scatter?.pointColor}
                              defaultValue="#00f2fe"
                              onChange={(v) => patchScatter({ pointColor: v })}
                              className="w-44"
              />
            </Field>

            <Field label={t('tianditu.config.rippleColor')}>
              <ColorInput
                              aria-label={t('tianditu.config.rippleColor')}
                              value={opt.scatter?.rippleColor}
                              defaultValue="#4facfe"
                              onChange={(v) => patchScatter({ rippleColor: v })}
                              className="w-44"
              />
            </Field>

            <Field label={t('tianditu.config.minSize')}>
              <NumberInput
                size="sm"
                min={4}
                max={30}
                value={opt.scatter?.minSize ?? 10}
                onChange={(v) =>
                  patchScatter({ minSize: v ?? 10 })
                }
              />
            </Field>

            <Field label={t('tianditu.config.maxSize')}>
              <NumberInput
                size="sm"
                min={10}
                max={60}
                value={opt.scatter?.maxSize ?? 26}
                onChange={(v) =>
                  patchScatter({ maxSize: v ?? 26 })
                }
              />
            </Field>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-ink-2 whitespace-nowrap">{t('tianditu.config.ripple')}</span>
              <Switch
                size="sm"
                checked={opt.scatter?.showRipple !== false}
                onChange={(checked) =>
                  patchScatter({ showRipple: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-ink-2 whitespace-nowrap">{t('tianditu.config.showLabel')}</span>
              <Switch
                size="sm"
                checked={opt.scatter?.showLabel !== false}
                onChange={(checked) =>
                  patchScatter({ showLabel: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-ink-2 whitespace-nowrap">{t('tianditu.config.showTooltip')}</span>
              <Switch
                size="sm"
                checked={opt.scatter?.showTooltip !== false}
                onChange={(checked) =>
                  patchScatter({ showTooltip: checked })
                }
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* 4. 飞线轨迹配置 */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-ink whitespace-nowrap">{t('tianditu.config.flightSection')}</span>
          <Switch
            size="sm"
            checked={opt.flight?.show !== false}
            onChange={(checked) =>
              patchFlight({ show: checked, lineWidth: opt.flight?.lineWidth ?? 2 })
            }
          />
        </div>

        {opt.flight?.show !== false ? (
          <div className="flex flex-col gap-2 pt-1">
            <Field label={t('tianditu.config.flightColor')}>
              <ColorInput
                value={opt.flight?.lineColor}
                defaultValue="rgba(0, 242, 254, 0.4)"
                onChange={(v) =>
                  patchFlight({ lineColor: v, lineWidth: opt.flight?.lineWidth ?? 2 })
                }
                className="w-40"
              />
            </Field>
            <Field label={t('lineDecor.config.thickness')}>
              <NumberInput
                size="sm"
                min={1}
                max={10}
                value={opt.flight?.lineWidth ?? 2}
                onChange={(v) =>
                  patchFlight({ lineWidth: v ?? 2 })
                }
              />
            </Field>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export const tiandituDef: WidgetDef = {
  type: 'tianditu',
  label: '天地图',
  icon: 'map-pin',
  group: 'chart',
  size: { w: 720, h: 480 },
  supportedEvents: ['click', 'markerClick', 'dataLoaded'],
  slots: [
    { key: 'xField', control: 'single', label: '地名/名称 (Name)' },
    { key: 'lngField', control: 'single', label: '经度 (Lng)' },
    { key: 'latField', control: 'single', label: '纬度 (Lat)' },
    { key: 'valueField', control: 'single', label: '数值/气泡大小 (Value)' },
    { key: 'toLngField', control: 'single', label: '终点经度 (ToLng)' },
    { key: 'toLatField', control: 'single', label: '终点纬度 (ToLat)' },
  ],
  defaults() {
    return {
      option: {
        base: { layerType: 'vec', filterTheme: 'dark-tech', showAnnotation: true },
        center: { locationPreset: 'china', centerLng: 108.9, centerLat: 34.2, zoom: 4 },
        interaction: { draggable: true, zoomable: true },
        scatter: {
          show: true,
          pointColor: '#00f2fe',
          rippleColor: '#4facfe',
          showRipple: true,
          minSize: 10,
          maxSize: 26,
          showLabel: true,
          showTooltip: true,
        },
        flight: {
          show: true,
          lineColor: 'rgba(0, 242, 254, 0.4)',
          lineWidth: 2,
        },
      },
      dataConfig: {
        kind: 'static',
        value: {
          points: [
            { name: '北京', lng: 116.4074, lat: 39.9042, value: 38200 },
            { name: '上海', lng: 121.4737, lat: 31.2304, value: 52100 },
            { name: '深圳', lng: 114.0579, lat: 22.5431, value: 43600 },
            { name: '成都', lng: 104.0665, lat: 30.5723, value: 29800 },
            { name: '武汉', lng: 114.3055, lat: 30.5928, value: 24500 },
            { name: '西安', lng: 108.9398, lat: 34.3416, value: 18900 },
          ],
        },
      },
    };
  },
  Render,
  Config,
};
