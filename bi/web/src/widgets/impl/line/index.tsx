/** line 折线图 */
import { useTranslation } from 'react-i18next';
import { buildSeriesOption } from './../chartBase';
import { EChart } from '../../render/EChart';
import type { WidgetDef } from '../../types';
import { LineChartFields } from '../chartConfig';

export const lineDef: WidgetDef = {
  type: 'line',
  label: '折线图',
  icon: 'dashboard',
  group: 'chart',
  size: { w: 480, h: 300 },
  slots: [
    { key: 'xField', control: 'single', label: 'X 轴类目 (jsonPath)' },
    { key: 'valueFields', control: 'multi', label: '度量系列 (jsonPath)' },
    { key: 'seriesField', control: 'single', label: '拆分系列 (jsonPath，可选)' },
  ],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
      chart: {
        smooth: false,
        area: false,
        showLegend: true,
        legendPos: 'top',
        valueAxisName: '',
        showDataZoom: false,
      },
    },
    dataConfig: {
      kind: 'static',
      value: {
        categories: ['一月', '二月', '三月', '四月'],
        series: [{ name: '示例系列', data: [120, 200, 150, 180] }],
      },
    },
  }),
  Render: ({ data, theme, widget, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;
    if (data.kind !== 'series' || data.categories.length === 0) {
      return widget.dataConfig.kind === 'dataset' ? <EmptyHint /> : <MappingHintShared />;
    }
    return <EChart option={buildSeriesOption(data, theme, 'line', widget.option.chart)} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    return (
      <LineChartFields
        chart={widget.option.chart as Record<string, unknown> | undefined}
        onChange={(patch) => onChange({ chart: { ...(widget.option.chart as Record<string, unknown>), ...patch } })}
        kind="line"
      />
    );
  },
};

/** 加载中占位（图表中心环形 + 文字，DOC-05 §9.9） */
export function LoadingHint() {
  const { t } = useTranslation('widgets');
  return (
    <div className="flex h-full w-full items-center justify-center gap-2 text-13" style={{ color: 'rgb(var(--screen-text-sub, 143 163 191))' }}>
      <span className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      {t('chart.loading')}
    </div>
  );
}

/** 取数失败占位：原因 + 重试由外层刷新按钮承担 */
export function ErrorHint({ message }: { message: string }) {
  const { t } = useTranslation('widgets');
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-1 px-3 text-center text-13"
      style={{ color: 'rgb(var(--screen-text-sub, 143 163 191))' }}
    >
      <span style={{ color: '#f368a0' }}>{t('chart.loadFailed')}</span>
      <span className="line-clamp-2 opacity-80">{message}</span>
    </div>
  );
}

export function MappingHintShared() {
  const { t } = useTranslation('widgets');
  return (
    <div
      className="flex h-full w-full items-center justify-center px-3 text-center text-13"
      style={{ color: 'rgb(var(--screen-text-sub, 143 163 191))' }}
    >
      {t('chart.mappingHint')}
    </div>
  );
}

/** 空数据占位：绑定数据集但本次查询无行（或映射列全空） */
export function EmptyHint() {
  const { t } = useTranslation('widgets');
  return (
    <div
      className="flex h-full w-full items-center justify-center px-3 text-center text-13"
      style={{ color: 'rgb(var(--screen-text-sub, 143 163 191))' }}
    >
      {t('chart.empty')}
    </div>
  );
}
