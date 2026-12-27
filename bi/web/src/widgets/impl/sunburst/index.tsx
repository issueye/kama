/**
 * 旭日图组件（sunburst，M60）：以同心扇形展示占比分布（本期单层平铺）。
 * items 形态：name 维度 + value 数值；主题取色走 charts/theme。
 */
import { useTranslation } from 'react-i18next';
import { EChart } from '../../render/EChart';
import { getChartTheme } from '@/charts/theme';
import type { WidgetDef } from '../../types';
import { EmptyHint, ErrorHint, LoadingHint } from '../line';
import { seriesAnimation } from '../chartBase';
import { Switch } from 'chestnut';
import { Select } from 'chestnut';

export interface SunburstOption {
  /** 显示名称标签 */
  showName?: boolean;
  /** 名称下追加数值标签 */
  showValue?: boolean;
  /** 扇形排序：desc 按值降序 / asc 升序 / none 原始顺序 */
  sort?: 'desc' | 'asc' | 'none';
}

const DEFAULT_ITEMS = [
  { name: '硬件', value: 320 },
  { name: '软件', value: 240 },
  { name: '服务', value: 180 },
  { name: '安全', value: 120 },
  { name: '其他', value: 60 },
];

/** 归一化后所有字段必填（供 Render 与 Config 消费，避免 boolean | undefined） */
export type NormalizedSunburstOption = Required<SunburstOption>;

/** 旭日图 option 归一化（DOC-06 §4.1）：sort 枚举白名单 + 布尔归一，Render 与 Config 共用 */
export function normalizeSunburstOption(option: unknown): NormalizedSunburstOption {
  const o = (option && typeof option === 'object' ? option : {}) as Record<string, unknown>;
  const sort = o.sort === 'asc' || o.sort === 'none' ? o.sort : 'desc';
  return {
    showName: o.showName !== false,
    showValue: o.showValue === true,
    sort,
  };
}

export const sunburstDef: WidgetDef = {
  type: 'sunburst',
  label: '旭日图',
  icon: 'indicator',
  group: 'chart',
  size: { w: 360, h: 300 },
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
      sort: 'desc',
    },
    dataConfig: { kind: 'static', value: { items: DEFAULT_ITEMS } },
  }),
  Render: ({ widget, data, theme, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;

    const opt = normalizeSunburstOption(widget.option);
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
        formatter: '{b}: {c} ({d}%)',
        backgroundColor: t.tooltipBg,
        borderColor: t.tooltipBorder,
        textStyle: { color: t.textColor, fontSize: 12 },
      },
      series: [
        {
          type: 'sunburst',
          data: items,
          sort: opt.sort,
          radius: ['10%', '76%'],
          center: ['50%', '55%'],
          nodeClick: false as const,
          label: {
            show: opt.showName,
            formatter: opt.showValue ? '{b}\n{c}' : '{b}',
            rotate: 0,
            color: t.textColor,
            fontSize: 12,
          },
          itemStyle: {
            borderColor: theme === 'light' ? '#ffffff' : '#0b1a33',
            borderWidth: 1,
          },
          emphasis: { focus: 'none' as const },
        },
      ],
    };

    return <EChart option={echartsOption} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    const { t } = useTranslation('widgets');
    const opt = normalizeSunburstOption(widget.option);
    const patch = (p: Partial<SunburstOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('sunburst.config.showName')}</span>
          <Switch size="sm" checked={opt.showName} onChange={(checked) => patch({ showName: checked })} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('sunburst.config.showValue')}</span>
          <Switch size="sm" checked={opt.showValue} onChange={(checked) => patch({ showValue: checked })} />
        </div>
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('sunburst.config.sort')}</span>
          <Select
            size="sm"
            value={opt.sort}
            onChange={(v) => patch({ sort: v as SunburstOption['sort'] })}
            options={[
              { value: 'desc', label: t('sunburst.sort.desc') },
              { value: 'asc', label: t('sunburst.sort.asc') },
              { value: 'none', label: t('sunburst.sort.none') },
            ]}
          />
        </label>
      </div>
    );
  },
};
