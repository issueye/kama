/**
 * 热力图组件（heatmap，M61）：二维类目轴 + 数值强度矩阵（坐标热力图 / 日历热力图同构）。
 * heat 形态：xField 列 → X 类目、yField 列 → Y 类目、valueField 列 → 强度值；
 * 色带与数值标签可配，取色走 charts/theme。
 */
import { useTranslation } from 'react-i18next';
import { EChart } from '../../render/EChart';
import { buildHeatOption } from '../chartBase';
import type { WidgetDef } from '../../types';
import { EmptyHint, ErrorHint, LoadingHint } from '../line';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';
import { ColorInput } from 'chestnut';

export interface HeatmapChartConfig {
  showValue: boolean;
  colorLow: string;
  colorHigh: string;
  yReverse: boolean;
  cellBorder: number;
}

/** 归一化热力图 option.chart 段（DOC-06 §4.1）：钳制 + 布尔归一，Render 与 Config 共用 */
export function normalizeHeatmapChart(chart: unknown): HeatmapChartConfig {
  const c = (chart && typeof chart === 'object' ? chart : {}) as Record<string, unknown>;
  const hex = (v: unknown, dflt: string) => (typeof v === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v) ? v : dflt);
  return {
    showValue: c.showValue === true,
    colorLow: hex(c.colorLow, '#0b2a4a'),
    colorHigh: hex(c.colorHigh, '#22c55e'),
    yReverse: c.yReverse === true,
    cellBorder: typeof c.cellBorder === 'number' ? Math.max(0, Math.min(4, Math.round(c.cellBorder))) : 1,
  };
}

const DEFAULT_X = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const DEFAULT_Y = ['0-6时', '6-12时', '12-18时', '18-24时'];
const DEFAULT_CELLS = DEFAULT_Y.flatMap((_, y) =>
  DEFAULT_X.map((_x, xi) => ({ x: xi, y, value: Math.round(((xi * 7 + y * 13) % 9) * 12 + 4) })),
);

export const heatmapDef: WidgetDef = {
  type: 'heatmap',
  label: '热力图',
  icon: 'grid',
  group: 'chart',
  size: { w: 520, h: 320 },
  slots: [
    { key: 'xField', label: 'X 轴类目 (jsonPath)', control: 'single' },
    { key: 'yField', label: 'Y 轴类目 (jsonPath)', control: 'single' },
    { key: 'valueField', label: '强度数值 (jsonPath)', control: 'single' },
  ],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
      chart: {
        showValue: false,
        colorLow: '#0b2a4a',
        colorHigh: '#22c55e',
        yReverse: false,
        cellBorder: 1,
      },
    },
    dataConfig: {
      kind: 'static',
      value: { xCats: DEFAULT_X, yCats: DEFAULT_Y, cells: DEFAULT_CELLS },
    },
  }),
  Render: ({ data, theme, widget, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;
    if (data.kind !== 'heat' || data.cells.length === 0) {
      return widget.dataConfig.kind === 'dataset' ? <EmptyHint /> : <EmptyHint />;
    }
    return <EChart option={buildHeatOption(data, theme, widget.option.chart)} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    const { t } = useTranslation('widgets');
    const opt = normalizeHeatmapChart(widget.option.chart);
    const patch = (p: Partial<HeatmapChartConfig>) => onChange({ chart: { ...(widget.option.chart as Record<string, unknown>), ...p } });

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('heatmap.config.showValue')}</span>
          <Switch size="sm" checked={opt.showValue} onChange={(checked) => patch({ showValue: checked })} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('heatmap.config.colorLow')}</span>
          <ColorInput value={opt.colorLow} defaultValue="#0b2a4a" onChange={(v) => patch({ colorLow: v })} className="w-40" />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('heatmap.config.colorHigh')}</span>
          <ColorInput value={opt.colorHigh} defaultValue="#22c55e" onChange={(v) => patch({ colorHigh: v })} className="w-40" />
        </div>
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('heatmap.config.cellBorder')}</span>
          <div className="w-40 shrink-0">
            <NumberInput size="sm" min={0} max={4} value={opt.cellBorder} onChange={(v) => patch({ cellBorder: v ?? 1 })} />
          </div>
        </label>
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('heatmap.config.yReverse')}</span>
          <Switch size="sm" checked={opt.yReverse} onChange={(checked) => patch({ yReverse: checked })} />
        </div>
      </div>
    );
  },
};
