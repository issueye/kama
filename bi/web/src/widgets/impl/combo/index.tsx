/**
 * 复合图表组件（combo，M59）：折线 + 柱状混排，双 Y 轴。
 * 渲染复用 buildSeriesOption（kind='bar' 为基型，逐系列经 chart.seriesConfigs 覆盖类型/轴/样式），
 * seriesConfigs 首次在此暴露配置 UI：逐系列可选柱/线与左/右 Y 轴。
 */
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef } from '../../types';
import { buildSeriesOption, type SeriesItemConfig } from '../chartBase';
import { LineChartFields } from '../chartConfig';
import { EmptyHint, ErrorHint, LoadingHint, MappingHintShared } from '../line';
import { EChart } from '../../render/EChart';
import { Select } from 'chestnut';

/**
 * 逐系列默认分配（纯函数，导出供单测）：
 * 第 1 系列柱/左轴，第 2 系列线/右轴，其余柱/左轴；
 * configured 按下标覆盖默认（用户在面板中的显式配置优先），name 恒取数据系列名。
 */
export function resolveComboSeriesConfigs(
  names: string[],
  configured?: SeriesItemConfig[],
): SeriesItemConfig[] {
  return names.map((name, idx) => {
    const fallback: SeriesItemConfig = {
      name,
      type: idx === 1 ? 'line' : 'bar',
      yAxisIndex: idx === 1 ? 1 : 0,
    };
    const conf = configured?.[idx];
    return conf ? { ...fallback, ...conf, name: conf.name ?? name } : fallback;
  });
}

export const comboDef: WidgetDef = {
  type: 'combo',
  label: '复合图表',
  icon: 'chart',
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
        showLegend: true,
        legendPos: 'top',
        showYAxis2: true,
        valueAxisName: '',
        yAxis2Name: '',
      },
    },
    dataConfig: {
      kind: 'static',
      value: {
        categories: ['1月', '2月', '3月', '4月', '5月', '6月'],
        series: [
          { name: '销售额', data: [120, 200, 150, 280, 220, 320] },
          { name: '利润率', data: [12, 18, 15, 22, 20, 26] },
        ],
      },
    },
  }),
  Render: ({ widget, data, theme, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;
    if (data.kind !== 'series' || data.categories.length === 0) {
      return widget.dataConfig.kind === 'dataset' ? <EmptyHint /> : <MappingHintShared />;
    }
    const seriesNames = data.series.map((s) => s.name);
    const chart = {
      ...(widget.option.chart ?? {}),
      seriesConfigs: resolveComboSeriesConfigs(
        seriesNames,
        (widget.option.chart as { seriesConfigs?: SeriesItemConfig[] } | undefined)?.seriesConfigs,
      ),
    };
    return <EChart option={buildSeriesOption(data, theme, 'bar', chart)} className="h-full w-full" />;
  },
  Config: ComboConfig,
};

function ComboConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const chart = (widget.option.chart ?? {}) as Record<string, unknown>;
  const patchChart = (p: Record<string, unknown>): void => onChange({ chart: { ...chart, ...p } });

  // 系列名来源：dataset → valueFields 映射；static → 静态 series 名
  const dc = widget.dataConfig;
  const seriesNames: string[] =
    dc.kind === 'dataset'
      ? (dc.mapping?.valueFields ?? [])
      : dc.kind === 'static'
        ? ((dc.value as { series?: Array<{ name: string }> } | undefined)?.series ?? []).map((s) => s.name)
        : [];

  const configured = (chart.seriesConfigs as SeriesItemConfig[] | undefined) ?? [];
  const resolved = resolveComboSeriesConfigs(seriesNames, configured);

  const setSeriesAt = (idx: number, p: Partial<SeriesItemConfig>): void => {
    const arr = resolved.map((c, i) => (i === idx ? { ...c, ...p } : c));
    patchChart({
      seriesConfigs: arr,
      // 任一系列绑定右轴时确保双轴开启；全部回到左轴则交还用户在「坐标轴」区的开关
      ...(arr.some((c) => c.yAxisIndex === 1) ? { showYAxis2: true } : {}),
    });
  };

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      {/* 系列配置（复合核心）：逐系列 类型 + Y 轴 */}
      <section className="flex flex-col gap-2">
        <p className="font-semibold text-ink">{t('combo.config.seriesSection')}</p>
        {seriesNames.length === 0 ? (
          <p className="text-ink-3">{t('combo.config.seriesEmpty')}</p>
        ) : (
          resolved.map((cur, idx) => {
            const name = seriesNames[idx];
            return (
              <div
                key={`${name}-${idx}`}
                className="flex items-center justify-between gap-2 rounded border border-line bg-canvas px-2 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-ink-2" title={name}>
                  {name}
                </span>
                <Select
                  size="sm"
                  className="w-20 shrink-0"
                  value={cur.type}
                  onChange={(val) => setSeriesAt(idx, { type: val as 'bar' | 'line' })}
                  options={[
                    { value: 'bar', label: t('combo.config.bar') },
                    { value: 'line', label: t('combo.config.line') },
                  ]}
                />
                <Select
                  size="sm"
                  className="w-20 shrink-0"
                  value={String(cur.yAxisIndex ?? 0)}
                  onChange={(val) => setSeriesAt(idx, { yAxisIndex: val === '1' ? 1 : 0 })}
                  options={[
                    { value: '0', label: t('combo.config.leftAxis') },
                    { value: '1', label: t('combo.config.rightAxis') },
                  ]}
                />
              </div>
            );
          })
        )}
      </section>

      {/* 其余坐标轴/图例/网格控件复用 line/bar 体系 */}
      <LineChartFields chart={chart} onChange={(p) => patchChart(p)} kind="bar" />
    </div>
  );
}
