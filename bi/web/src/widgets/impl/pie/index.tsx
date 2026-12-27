/** pie 饼图（环形） */
import { buildPieOption } from './../chartBase';
import { EChart } from '../../render/EChart';
import type { WidgetDef } from '../../types';
import { ErrorHint, EmptyHint, LoadingHint, MappingHintShared } from '../line';
import { PieChartFields } from '../chartConfig';

export const pieDef: WidgetDef = {
  type: 'pie',
  label: '饼图',
  icon: 'dashboard',
  group: 'chart',
  size: { w: 380, h: 300 },
  slots: [
    { key: 'nameField', control: 'single', label: '名称维度 (jsonPath)' },
    { key: 'valueField', control: 'single', label: '数值度量 (jsonPath)' },
  ],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
      // legendPos 必须显式写入：parseChartExtras 兜底为 top，而配置面板默认显示 bottom，
      // 缺键会导致「UI 显示底部、实际渲染顶部」的漂移（M52）
      chart: { donut: true, rose: false, showLegend: true, showLabel: true, legendPos: 'bottom' },
    },
    dataConfig: {
      kind: 'static',
      value: {
        items: [
          { name: '硬件', value: 320 },
          { name: '软件', value: 240 },
          { name: '服务', value: 180 },
        ],
      },
    },
  }),
  Render: ({ data, theme, widget, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;
    if (data.kind !== 'items' || data.items.length === 0) {
      return widget.dataConfig.kind === 'dataset' ? <EmptyHint /> : <MappingHintShared />;
    }
    return <EChart option={buildPieOption(data, theme, widget.option.chart)} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    return (
      <PieChartFields
        chart={widget.option.chart as Record<string, unknown> | undefined}
        onChange={(patch) => onChange({ chart: { ...(widget.option.chart as Record<string, unknown>), ...patch } })}
      />
    );
  },
};
