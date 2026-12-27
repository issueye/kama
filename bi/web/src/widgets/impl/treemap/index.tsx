/**
 * 矩形树图组件（treemap，M60）：以嵌套矩形面积展示占比分布（本期单层平铺）。
 * items 形态：name 维度 + value 数值；主题取色走 charts/theme。
 */
import { useTranslation } from 'react-i18next';
import { EChart } from '../../render/EChart';
import { getChartTheme } from '@/charts/theme';
import type { WidgetDef } from '../../types';
import { EmptyHint, ErrorHint, LoadingHint } from '../line';
import { seriesAnimation } from '../chartBase';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';

export interface TreemapOption {
  /** 显示名称标签 */
  showName?: boolean;
  /** 名称下追加数值标签 */
  showValue?: boolean;
  /** 单元格间隙 px（1~8） */
  gap?: number;
  /** 缩放漫游（滚轮缩放/拖拽平移） */
  roam?: boolean;
}

const DEFAULT_ITEMS = [
  { name: '硬件', value: 320 },
  { name: '软件', value: 240 },
  { name: '服务', value: 180 },
  { name: '安全', value: 120 },
  { name: '其他', value: 60 },
];

/** 归一化后所有字段必填（供 Render 与 Config 消费，避免 boolean | undefined） */
export type NormalizedTreemapOption = Required<TreemapOption>;

/** 矩形树图 option 归一化（DOC-06 §4.1）：数值钳制 + 布尔归一，Render 与 Config 共用 */
export function normalizeTreemapOption(option: unknown): NormalizedTreemapOption {
  const o = (option && typeof option === 'object' ? option : {}) as Record<string, unknown>;
  return {
    showName: o.showName !== false,
    showValue: o.showValue === true,
    gap: typeof o.gap === 'number' ? Math.max(1, Math.min(8, Math.round(o.gap))) : 2,
    roam: o.roam === true,
  };
}

export const treemapDef: WidgetDef = {
  type: 'treemap',
  label: '矩形树图',
  icon: 'layout',
  group: 'chart',
  size: { w: 420, h: 300 },
  slots: [
    { key: 'nameField', label: '名称维度 (jsonPath)', control: 'single' },
    { key: 'valueField', label: '数值度量 (jsonPath)', control: 'single' },
  ],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
      showName: true,
      showValue: false,
      gap: 2,
      roam: false,
    },
    dataConfig: { kind: 'static', value: { items: DEFAULT_ITEMS } },
  }),
  Render: ({ widget, data, theme, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;

    const opt = normalizeTreemapOption(widget.option);
    const t = getChartTheme(theme);
    let items: Array<{ name: string; value: number }> = DEFAULT_ITEMS;
    let hasData = false;

    if (data.kind === 'items') {
      items = data.items;
      hasData = data.items.length > 0;
    } else if (widget.dataConfig.kind === 'static') {
      const v = widget.dataConfig.value as { items?: Array<{ name: string; value: number }> };
      if (v?.items && Array.isArray(v.items)) items = v.items;
      hasData = items.length > 0;
    }

    if (!hasData) return <EmptyHint />;

    const echartsOption = {
      ...seriesAnimation(),
      color: t.palette,
      tooltip: {
        trigger: 'item' as const,
        formatter: '{b}: {c}',
        backgroundColor: t.tooltipBg,
        borderColor: t.tooltipBorder,
        textStyle: { color: t.textColor, fontSize: 12 },
      },
      series: [
        {
          type: 'treemap',
          data: items,
          roam: opt.roam,
          nodeClick: false as const,
          breadcrumb: { show: false },
          leafDepth: 1,
          squareRatio: 1,
          gapWidth: opt.gap,
          label: {
            show: opt.showName,
            formatter: opt.showValue ? '{b}\n{c}' : '{b}',
            overflow: 'truncate' as const,
            color: t.textColor,
            fontSize: 12,
          },
          upperLabel: { show: false },
          itemStyle: {
            borderColor: theme === 'light' ? '#ffffff' : '#0b1a33',
            borderWidth: 1,
          },
        },
      ],
    };

    return <EChart option={echartsOption} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    const { t } = useTranslation('widgets');
    const opt = normalizeTreemapOption(widget.option);
    const patch = (p: Partial<TreemapOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('treemap.config.showName')}</span>
          <Switch size="sm" checked={opt.showName} onChange={(checked) => patch({ showName: checked })} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('treemap.config.showValue')}</span>
          <Switch size="sm" checked={opt.showValue} onChange={(checked) => patch({ showValue: checked })} />
        </div>
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('treemap.config.gap')}</span>
          <div className="w-40 shrink-0">
            <NumberInput size="sm" min={1} max={8} value={opt.gap} onChange={(v) => patch({ gap: v ?? 2 })} />
          </div>
        </label>
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('treemap.config.roam')}</span>
          <Switch size="sm" checked={opt.roam} onChange={(checked) => patch({ roam: checked })} />
        </div>
      </div>
    );
  },
};
