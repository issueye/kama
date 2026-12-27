/** bar 柱状图 */
import { buildSeriesOption } from './../chartBase';
import { EChart } from '../../render/EChart';
import type { WidgetDef } from '../../types';
import { ErrorHint, EmptyHint, LoadingHint, MappingHintShared } from '../line';
import { LineChartFields } from '../chartConfig';

export const barDef: WidgetDef = {
  type: 'bar',
  label: '柱状图',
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
        stack: false,
        horizontal: false,
        showLegend: true,
        legendPos: 'top',
        valueAxisName: '',
        showDataZoom: false,
      },
    },
    dataConfig: {
      kind: 'static',
      value: {
        categories: ['华东', '华北', '华南', '西南'],
        series: [{ name: '示例系列', data: [320, 280, 210, 160] }],
      },
    },
  }),
  Render: ({ data, theme, widget, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;
    if (data.kind !== 'series' || data.categories.length === 0) {
      return widget.dataConfig.kind === 'dataset' ? <EmptyHint /> : <MappingHintShared />;
    }
    return <EChart option={buildSeriesOption(data, theme, 'bar', widget.option.chart)} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    return (
      <LineChartFields
        chart={widget.option.chart as Record<string, unknown> | undefined}
        onChange={(patch) => onChange({ chart: { ...(widget.option.chart as Record<string, unknown>), ...patch } })}
        kind="bar"
      />
    );
  },
};
