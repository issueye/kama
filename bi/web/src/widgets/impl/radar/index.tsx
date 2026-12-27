/**
 * 雷达图组件（radar）：展示多维评估指标与系列能力对比。
 * 扩展多边形/圆环、刻度圈数、线条粗细、填充透明度、半径等高级配置。
 */
import { useTranslation } from 'react-i18next';
import { EChart } from '../../render/EChart';
import { getChartTheme } from '@/charts/theme';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { EmptyHint, ErrorHint, LoadingHint } from '../line';
import { NumberInput } from 'chestnut';
import { LEGEND_POS_OPTIONS, legendLayout, seriesAnimation } from '../chartBase';
import { Switch } from 'chestnut';
import { Select } from 'chestnut';

export interface RadarOption {
  shape?: 'polygon' | 'circle';
  splitNumber?: number;
  lineWidth?: number;
  areaOpacity?: number;
  radius?: number;
  showLegend?: boolean;
  /** 图例位置（M56：统一四值语义 top/bottom/left/right） */
  legendPos?: string;
}

const DEFAULT_CATEGORIES = ['技术能力', '业务理解', '交付速度', '代码质量', '团队协同', '创新探索'];
const DEFAULT_SERIES = [
  { name: '团队平均', data: [80, 85, 70, 90, 88, 75] },
  { name: '标杆水平', data: [95, 90, 88, 98, 92, 90] },
];

export const radarDef: WidgetDef = {
  type: 'radar',
  label: '雷达图',
  icon: 'radar',
  group: 'chart',
  size: { w: 400, h: 320 },
  slots: [
    { key: 'xField', label: '指标维度 (jsonPath)', control: 'single' },
    { key: 'valueFields', label: '度量系列 (jsonPath)', control: 'multi' },
  ],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      shape: 'polygon',
      splitNumber: 4,
      lineWidth: 2,
      areaOpacity: 0.3,
      radius: 65,
      showLegend: true,
      legendPos: 'bottom',
    },
    dataConfig: {
      kind: 'static',
      value: {
        categories: DEFAULT_CATEGORIES,
        series: DEFAULT_SERIES,
      },
    },
  }),
  Render: ({ widget, data, theme, loading, error }: WidgetRenderProps) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;

    const opt = (widget.option ?? {}) as RadarOption;
    const t = getChartTheme(theme);
    let categories = DEFAULT_CATEGORIES;
    let series = DEFAULT_SERIES;
    let hasData = false;

    if (data.kind === 'series') {
      categories = data.categories;
      series = data.series;
      hasData = data.categories.length > 0;
    } else if (widget.dataConfig.kind === 'static') {
      const v = widget.dataConfig.value as {
        categories?: string[];
        series?: Array<{ name: string; data: number[] }>;
      };
      if (v?.categories && Array.isArray(v.categories)) categories = v.categories;
      if (v?.series && Array.isArray(v.series)) series = v.series;
      hasData = categories.length > 0;
    }

    if (!hasData) return <EmptyHint />;

    // 计算各维度的最大值，生成 radar.indicator
    const indicators = categories.map((name, i) => {
      let maxVal = 100;
      series.forEach((s) => {
        const val = s.data[i] ?? 0;
        if (val > maxVal) maxVal = Math.ceil(val * 1.2);
      });
      return { name, max: maxVal };
    });

    const splitNumber = typeof opt.splitNumber === 'number' ? Math.max(2, Math.min(8, opt.splitNumber)) : 4;
    const radius = `${typeof opt.radius === 'number' ? Math.max(30, Math.min(85, opt.radius)) : 65}%`;
    const lineWidth = typeof opt.lineWidth === 'number' ? Math.max(1, Math.min(6, opt.lineWidth)) : 2;

    const echartsOption = {
      ...seriesAnimation(),
      color: t.palette,
      tooltip: {
        trigger: 'item',
        backgroundColor: t.tooltipBg,
        borderColor: t.tooltipBorder,
        textStyle: { color: t.textColor, fontSize: 12 },
      },
      legend: {
        show: opt.showLegend ?? true,
        ...legendLayout(opt.legendPos ?? 'bottom'),
        textStyle: { color: t.subText_color, fontSize: 11 },
      },
      radar: {
        shape: opt.shape ?? 'polygon',
        splitNumber,
        radius,
        center: ['50%', opt.legendPos === 'top' ? '54%' : '48%'],
        indicator: indicators,
        axisName: {
          color: t.subText_color,
          fontSize: 11,
        },
        splitArea: {
          show: true,
          areaStyle: {
            color:
              theme === 'light'
                ? ['rgba(46, 70, 104, 0.03)', 'rgba(46, 70, 104, 0.07)']
                : ['rgba(255, 255, 255, 0.02)', 'rgba(255, 255, 255, 0.05)'],
          },
        },
        axisLine: {
          lineStyle: { color: t.axisLine },
        },
        splitLine: {
          lineStyle: { color: t.splitLine },
        },
      },
      series: [
        {
          type: 'radar',
          data: series.map((s) => ({
            value: s.data,
            name: s.name,
            areaStyle: {
              opacity: typeof opt.areaOpacity === 'number' ? opt.areaOpacity : 0.3,
            },
            lineStyle: {
              width: lineWidth,
            },
          })),
        },
      ],
    };

    return <EChart option={echartsOption} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }: WidgetConfigProps) => {
    const { t } = useTranslation('widgets');
    const opt = (widget.option ?? {}) as RadarOption;
    const patch = (p: Partial<RadarOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('radar.config.shape')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.shape ?? 'polygon'}
            onChange={(val) => patch({ shape: val as RadarOption['shape'] })}
            options={[
              { value: 'polygon', label: t('radar.config.polygon') },
              { value: 'circle', label: t('radar.config.circle') },
            ]}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('radar.config.splitNumber')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={2}
              max={8}
              value={opt.splitNumber ?? 4}
              onChange={(v) => patch({ splitNumber: v ?? 4 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('radar.config.lineWidth')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={1}
              max={6}
              value={opt.lineWidth ?? 2}
              onChange={(v) => patch({ lineWidth: v ?? 2 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('radar.config.areaOpacity')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0}
              max={1}
              step={0.05}
              value={opt.areaOpacity ?? 0.3}
              onChange={(v) => patch({ areaOpacity: v ?? 0.3 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('radar.config.radius')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={30}
              max={85}
              value={opt.radius ?? 65}
              onChange={(v) => patch({ radius: v ?? 65 })}
            />
          </div>
        </label>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('chart.legend.show')}</span>
          <Switch
            size="sm"
            checked={opt.showLegend !== false}
            onChange={(checked) => patch({ showLegend: checked })}
          />
        </div>

        {opt.showLegend !== false ? (
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('chart.legend.pos')}</span>
            <Select
              size="sm"
              className="w-40 shrink-0"
              value={opt.legendPos ?? 'bottom'}
              onChange={(val) => patch({ legendPos: String(val) })}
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
