/** scatter 散点图：类目轴模式复用 series 形态；数值双轴模式（M61）经 point 形态真实落坐标 */
import { buildPointScatterOption, buildSeriesOption } from './../chartBase';
import { EChart } from '../../render/EChart';
import type { WidgetDef } from '../../types';
import { EmptyHint, ErrorHint, LoadingHint, MappingHintShared } from '../line';
import { LineChartFields } from '../chartConfig';

export const scatterDef: WidgetDef = {
  type: 'scatter',
  label: '散点图',
  icon: 'scatter',
  group: 'chart',
  size: { w: 480, h: 300 },
  slots: [
    { key: 'xField', control: 'single', label: 'X 轴字段 (jsonPath)' },
    { key: 'yField', control: 'single', label: 'Y 轴数值 (jsonPath，与 X 均为数值列 → 数值坐标轴模式)' },
    { key: 'valueFields', control: 'multi', label: '数值系列 (jsonPath，类目模式)' },
    { key: 'seriesField', control: 'single', label: '拆分系列 (jsonPath，可选)' },
  ],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
      chart: {
        symbolSize: 12,
        showLegend: true,
        legendPos: 'top',
        valueAxisName: '',
        showDataZoom: false,
      },
    },
    dataConfig: {
      kind: 'static',
      value: {
        categories: ['一月', '二月', '三月', '四月', '五月'],
        series: [{ name: '示例系列', data: [120, 200, 150, 180, 260] }],
      },
    },
  }),
  Render: ({ data, theme, widget, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;
    // 数值坐标轴模式（M61）：x/y 均为数值列时适配器产出 point 形态，点位真实落坐标
    if (data.kind === 'point') {
      if (data.groups.length === 0) return <EmptyHint />;
      return <EChart option={buildPointScatterOption(data, theme, widget.option.chart)} className="h-full w-full" />;
    }
    if (data.kind !== 'series' || data.categories.length === 0) {
      return widget.dataConfig.kind === 'dataset' ? <EmptyHint /> : <MappingHintShared />;
    }
    return <EChart option={buildSeriesOption(data, theme, 'scatter', widget.option.chart)} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    return (
      <LineChartFields
        chart={widget.option.chart as Record<string, unknown> | undefined}
        onChange={(patch) => onChange({ chart: { ...(widget.option.chart as Record<string, unknown>), ...patch } })}
        kind="scatter"
      />
    );
  },
};
