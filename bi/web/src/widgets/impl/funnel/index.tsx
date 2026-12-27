/**
 * 漏斗图组件（funnel）：展示业务转化路径与流失漏斗（如：曝光 -> 点击 -> 注册 -> 付费）。
 * M20：主题取色合规、loading/error/empty 三态、图例显隐可配。
 */
import { useTranslation } from 'react-i18next';
import { EChart } from '../../render/EChart';
import { getChartTheme } from '@/charts/theme';
import type { WidgetDef } from '../../types';
import { EmptyHint, ErrorHint, LoadingHint } from '../line';
import { LEGEND_POS_OPTIONS, legendLayout, seriesAnimation } from '../chartBase';
import { Select } from 'chestnut';

export interface FunnelOption {
  sort?: 'descending' | 'ascending' | 'none';
  gap?: number;
  labelPosition?: 'inside' | 'outside' | 'right';
  showLegend?: boolean;
  /** 图例位置（M56：与 chartBase 四值语义统一，缺省 left） */
  legendPos?: string;
}

const DEFAULT_ITEMS = [
  { name: '访问量', value: 100 },
  { name: '咨询量', value: 75 },
  { name: '线索量', value: 50 },
  { name: '成单量', value: 25 },
];

export const funnelDef: WidgetDef = {
  type: 'funnel',
  label: '漏斗图',
  icon: 'filter',
  group: 'chart',
  size: { w: 400, h: 300 },
  slots: [
    { key: 'nameField', label: '阶段名称 (jsonPath)', control: 'single' },
    { key: 'valueField', label: '阶段数值 (jsonPath)', control: 'single' },
  ],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      sort: 'descending',
      gap: 2,
      labelPosition: 'inside',
      showLegend: true,
      legendPos: 'left',
    },
    dataConfig: { kind: 'static', value: { items: DEFAULT_ITEMS } },
  }),
  Render: ({ widget, data, theme, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;

    const opt = (widget.option ?? {}) as FunnelOption;
    const t = getChartTheme(theme);
    let items: Array<{ name: string; value: number }> = DEFAULT_ITEMS;
    let hasData = false;

    if (data.kind === 'items') {
      // 数据集空行不再回退演示数据（M20 空态语义）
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
        trigger: 'item',
        formatter: '{b} : {c} ({d}%)',
        backgroundColor: t.tooltipBg,
        borderColor: t.tooltipBorder,
        textStyle: { color: t.textColor, fontSize: 12 },
      },
      legend: {
        show: opt.showLegend !== false,
        ...legendLayout(opt.legendPos ?? 'left'),
        textStyle: { color: t.subText_color, fontSize: 11 },
      },
      series: [
        {
          name: widget.name,
          type: 'funnel',
          left: '15%',
          top: 20,
          bottom: 20,
          width: '70%',
          min: 0,
          minSize: '10%',
          maxSize: '100%',
          sort: opt.sort ?? 'descending',
          gap: opt.gap ?? 2,
          label: {
            show: true,
            position: opt.labelPosition ?? 'inside',
            formatter: '{b}: {c}',
            color: opt.labelPosition === 'inside' ? t.textColor : t.subText_color,
          },
          labelLine: {
            length: 10,
            lineStyle: {
              width: 1,
              type: 'solid',
              color: t.axisLine,
            },
          },
          itemStyle: {
            borderColor: theme === 'light' ? '#ffffff' : '#0b1a33',
            borderWidth: 1,
          },
          data: items,
        },
      ],
    };

    return <EChart option={echartsOption} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    const { t } = useTranslation('widgets');
    const opt = (widget.option ?? {}) as FunnelOption;

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('funnel.config.sort')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.sort ?? 'descending'}
            onChange={(val) => onChange({ sort: val as FunnelOption['sort'] })}
            options={[
              { value: 'descending', label: t('funnel.config.sortDesc') },
              { value: 'ascending', label: t('funnel.config.sortAsc') },
              { value: 'none', label: t('funnel.config.sortNone') },
            ]}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('funnel.config.gap')}</span>
          <input
            type="number"
            min={0}
            max={20}
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={opt.gap ?? 2}
            onChange={(e) => onChange({ gap: Number(e.target.value) || 0 })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('chart.labelPos2')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.labelPosition ?? 'inside'}
            onChange={(val) => onChange({ labelPosition: val as FunnelOption['labelPosition'] })}
            options={[
              { value: 'inside', label: t('funnel.config.posInside') },
              { value: 'outside', label: t('funnel.config.posOutside') },
              { value: 'right', label: t('funnel.config.posRight') },
            ]}
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('chart.legend.show')}</span>
          <input type="checkbox" checked={opt.showLegend !== false} onChange={(e) => onChange({ showLegend: e.target.checked })} />
        </label>

        {opt.showLegend !== false ? (
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('chart.legend.pos')}</span>
            <Select
              size="sm"
              className="w-40 shrink-0"
              value={opt.legendPos ?? 'left'}
              onChange={(val) => onChange({ legendPos: String(val) })}
              options={LEGEND_POS_OPTIONS.map((o) => ({
                value: o.value,
                label: t(`chart.legendShort.${o.value}`),
              }))}
            />
          </label>
        ) : null}
      </div>
    );
  },
};
