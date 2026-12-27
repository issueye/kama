/**
 * 图表私有配置控件（符合 ECharts 直觉体系结构）：
 * 将配置清晰组织为：
 * 1. 【坐标轴 (Axis)】：X 轴刻度旋转、Y 轴名称/单位/分割线、双 Y 轴支持
 * 2. 【系列图形 (Series)】：折线/柱状形态、平滑、面积、堆叠、圆角、柱宽、数值标签
 * 3. 【图例与提示 (Legend/Tooltip)】：图例位置/排列、Tooltip 触发与指示器
 * 4. 【网格与边距 (Grid/DataZoom)】：Grid 上下左右留白、DataZoom 缩放条
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChartExtras } from './chartBase';
import { NumberInput } from 'chestnut';
import { Switch } from 'chestnut';
import { Select } from 'chestnut';
import { Icon } from 'chestnut';

interface FieldsProps {
  chart: Record<string, unknown> | undefined;
  onChange: (patch: Partial<ChartExtras>) => void;
  kind: 'line' | 'bar' | 'pie' | 'scatter';
}

const bool = (v: unknown, dflt: boolean): boolean => (typeof v === 'boolean' ? v : dflt);

function SectionHeader({
  title,
  icon,
  open,
  onToggle,
}: {
  title: string;
  icon: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center justify-between py-1 text-xs font-semibold text-ink transition-colors hover:text-brand"
    >
      <span className="flex items-center gap-1.5">
        <Icon name={icon} className="size-3.5 text-brand" />
        {title}
      </span>
      <span className="text-[10px] text-ink-3">{open ? '▲' : '▼'}</span>
    </button>
  );
}

export function LineChartFields({ chart, onChange, kind }: FieldsProps) {
  const { t } = useTranslation('widgets');
  const [openAxis, setOpenAxis] = useState(true);
  const [openSeries, setOpenSeries] = useState(true);
  const [openLegend, setOpenLegend] = useState(false);
  const [openGrid, setOpenGrid] = useState(false);

  // Axis
  const xAxisRotate = typeof chart?.xAxisRotate === 'number' ? chart.xAxisRotate : 0;
  const xAxisSplitLine = bool(chart?.xAxisSplitLine, false);
  const valueAxisName = typeof chart?.valueAxisName === 'string' ? chart.valueAxisName : '';
  const valueAxisUnit = typeof chart?.valueAxisUnit === 'string' ? chart.valueAxisUnit : '';
  const splitLine = bool(chart?.splitLine, true);
  const splitLineType = chart?.splitLineType === 'solid' ? 'solid' : 'dashed';
  const showYAxis2 = bool(chart?.showYAxis2, false);
  const yAxis2Name = typeof chart?.yAxis2Name === 'string' ? chart.yAxis2Name : '';
  const yAxis2Unit = typeof chart?.yAxis2Unit === 'string' ? chart.yAxis2Unit : '';
  const yAxis2SplitLine = bool(chart?.yAxis2SplitLine, false);

  // Series
  const smooth = bool(chart?.smooth, false);
  const area = bool(chart?.area, false);
  const symbolSize = typeof chart?.symbolSize === 'number' ? chart.symbolSize : (kind === 'scatter' ? 12 : 5);
  const stack = bool(chart?.stack, false);
  const horizontal = bool(chart?.horizontal, false);
  const barMaxWidth = typeof chart?.barMaxWidth === 'number' ? chart.barMaxWidth : 28;
  const rounded = bool(chart?.rounded, false);
  const showDataLabel = bool(chart?.showDataLabel, false);
  const dataLabelPos = typeof chart?.dataLabelPos === 'string' ? chart.dataLabelPos : 'top';

  // Legend & Tooltip
  const showLegend = bool(chart?.showLegend, true);
  const legendPos = typeof chart?.legendPos === 'string' ? chart.legendPos : 'top';
  const legendOrient = typeof chart?.legendOrient === 'string' ? chart.legendOrient : (legendPos === 'left' || legendPos === 'right' ? 'vertical' : 'horizontal');
  const tooltipTrigger = chart?.tooltipTrigger === 'item' ? 'item' : 'axis';
  const tooltipPointer = typeof chart?.tooltipPointer === 'string' ? chart.tooltipPointer : 'line';

  // Grid & DataZoom
  const gridTop = typeof chart?.gridTop === 'number' ? chart.gridTop : 34;
  const gridBottom = typeof chart?.gridBottom === 'number' ? chart.gridBottom : 30;
  const gridLeft = typeof chart?.gridLeft === 'number' ? chart.gridLeft : 44;
  const gridRight = typeof chart?.gridRight === 'number' ? chart.gridRight : (showYAxis2 ? 44 : 24);
  const showDataZoom = bool(chart?.showDataZoom, false);

  return (
    <div className="flex flex-col gap-3 text-xs text-ink-2">
      {/* 1. 坐标轴 (Axis) */}
      <div className="flex flex-col gap-2 rounded border border-line bg-canvas p-2.5">
        <SectionHeader title={t('chart.section.axis')} icon="grid" open={openAxis} onToggle={() => setOpenAxis(!openAxis)} />
        {openAxis && (
          <div className="flex flex-col gap-2 pt-1">
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('chart.axis.xRotate')}</span>
              <Select
                size="sm"
                value={String(xAxisRotate)}
                onChange={(v) => onChange({ xAxisRotate: Number(v) })}
                options={[
                  { value: '0', label: t('chart.axis.rotate0') },
                  { value: '30', label: t('chart.axis.rotate30') },
                  { value: '45', label: t('chart.axis.rotate45') },
                  { value: '90', label: t('chart.axis.rotate90') },
                ]}
              />
            </label>
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('chart.axis.xSplitLine')}</span>
              <Switch size="sm" checked={xAxisSplitLine} onChange={(v) => onChange({ xAxisSplitLine: v })} />
            </div>

            <div className="my-1 border-t border-line/60" />

            {/* 左 Y 轴 */}
            <div className="font-semibold text-ink">{t('chart.axis.primaryY')}</div>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('chart.axis.name')}</span>
              <input
                type="text"
                className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
                placeholder={t('chart.axis.namePlaceholder')}
                value={valueAxisName}
                onChange={(e) => onChange({ valueAxisName: e.target.value })}
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('chart.axis.unit')}</span>
              <input
                type="text"
                className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
                placeholder={t('chart.axis.unitPlaceholder')}
                value={valueAxisUnit}
                onChange={(e) => onChange({ valueAxisUnit: e.target.value })}
              />
            </label>
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('chart.axis.splitLine')}</span>
              <Switch size="sm" checked={splitLine} onChange={(v) => onChange({ splitLine: v })} />
            </div>
            {splitLine && (
              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('chart.axis.splitLineType')}</span>
                <Select
                  size="sm"
                  value={splitLineType}
                  onChange={(v) => onChange({ splitLineType: v as any })}
                  options={[
                    { value: 'dashed', label: t('chart.lineType.dashed') },
                    { value: 'solid', label: t('chart.lineType.solid') },
                  ]}
                />
              </label>
            )}

            <div className="my-1 border-t border-line/60" />

            {/* 右 Y 轴（双 Y 轴） */}
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-ink whitespace-nowrap">{t('chart.axis.enableY2')}</span>
              <Switch size="sm" checked={showYAxis2} onChange={(v) => onChange({ showYAxis2: v })} />
            </div>
            {showYAxis2 && (
              <>
                <label className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.axis.y2Name')}</span>
                  <input
                    type="text"
                    className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
                    placeholder={t('chart.axis.y2NamePlaceholder')}
                    value={yAxis2Name}
                    onChange={(e) => onChange({ yAxis2Name: e.target.value })}
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.axis.y2Unit')}</span>
                  <input
                    type="text"
                    className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
                    placeholder={t('chart.axis.y2UnitPlaceholder')}
                    value={yAxis2Unit}
                    onChange={(e) => onChange({ yAxis2Unit: e.target.value })}
                  />
                </label>
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.axis.y2SplitLine')}</span>
                  <Switch size="sm" checked={yAxis2SplitLine} onChange={(v) => onChange({ yAxis2SplitLine: v })} />
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 2. 系列图形 (Series) */}
      <div className="flex flex-col gap-2 rounded border border-line bg-canvas p-2.5">
        <SectionHeader title={t('chart.section.series')} icon="dashboard" open={openSeries} onToggle={() => setOpenSeries(!openSeries)} />
        {openSeries && (
          <div className="flex flex-col gap-2 pt-1">
            {kind === 'line' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.series.smooth')}</span>
                  <Switch size="sm" checked={smooth} onChange={(checked) => onChange({ smooth: checked })} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.series.area')}</span>
                  <Switch size="sm" checked={area} onChange={(checked) => onChange({ area: checked })} />
                </div>
                <label className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.series.symbolSize')}</span>
                  <div className="w-40 shrink-0">
                    <NumberInput
                      size="sm"
                      min={0}
                      max={16}
                      value={symbolSize}
                      onChange={(v) => onChange({ symbolSize: v ?? 5 })}
                    />
                  </div>
                </label>
              </>
            )}

            {kind === 'scatter' && (
              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('chart.series.scatterSize')}</span>
                <div className="w-40 shrink-0">
                  <NumberInput
                    size="sm"
                    min={2}
                    max={40}
                    value={symbolSize}
                    onChange={(v) => onChange({ symbolSize: v ?? 12 })}
                  />
                </div>
              </label>
            )}

            {kind === 'bar' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.series.stack')}</span>
                  <Switch size="sm" checked={stack} onChange={(checked) => onChange({ stack: checked })} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.series.horizontal')}</span>
                  <Switch size="sm" checked={horizontal} onChange={(checked) => onChange({ horizontal: checked })} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.series.rounded')}</span>
                  <Switch size="sm" checked={rounded} onChange={(checked) => onChange({ rounded: checked })} />
                </div>
                <label className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.series.barMaxWidth')}</span>
                  <div className="w-40 shrink-0">
                    <NumberInput
                      size="sm"
                      min={4}
                      max={80}
                      value={barMaxWidth}
                      onChange={(v) => onChange({ barMaxWidth: v ?? 28 })}
                    />
                  </div>
                </label>
              </>
            )}

            {/* 数值标签 */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-line/60">
              <span className="shrink-0 whitespace-nowrap">{t('chart.series.dataLabel')}</span>
              <Switch size="sm" checked={showDataLabel} onChange={(checked) => onChange({ showDataLabel: checked })} />
            </div>

            {showDataLabel && (
              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('chart.series.dataLabelPos')}</span>
                <Select
                  size="sm"
                  value={dataLabelPos}
                  onChange={(v) => onChange({ dataLabelPos: v as any })}
                  options={[
                    { value: 'top', label: t('chart.labelPos.top') },
                    { value: 'inside', label: t('chart.labelPos.inside') },
                    { value: 'bottom', label: t('chart.labelPos.bottom') },
                    { value: 'right', label: t('chart.labelPos.right') },
                  ]}
                />
              </label>
            )}
          </div>
        )}
      </div>

      {/* 3. 图例与提示 (Legend / Tooltip) */}
      <div className="flex flex-col gap-2 rounded border border-line bg-canvas p-2.5">
        <SectionHeader title={t('chart.section.legend')} icon="list" open={openLegend} onToggle={() => setOpenLegend(!openLegend)} />
        {openLegend && (
          <div className="flex flex-col gap-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('chart.legend.show')}</span>
              <Switch size="sm" checked={showLegend} onChange={(v) => onChange({ showLegend: v })} />
            </div>
            {showLegend && (
              <>
                <label className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.legend.pos')}</span>
                  <Select
                    size="sm"
                    value={legendPos}
                    onChange={(v) => onChange({ legendPos: v as any })}
                    options={[
                      { value: 'top', label: t('chart.legend.top') },
                      { value: 'bottom', label: t('chart.legend.bottom') },
                      { value: 'left', label: t('chart.legend.left') },
                      { value: 'right', label: t('chart.legend.right') },
                    ]}
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('chart.legend.orient')}</span>
                  <Select
                    size="sm"
                    value={legendOrient}
                    onChange={(v) => onChange({ legendOrient: v as any })}
                    options={[
                      { value: 'horizontal', label: t('chart.legend.horizontal') },
                      { value: 'vertical', label: t('chart.legend.vertical') },
                    ]}
                  />
                </label>
              </>
            )}

            <div className="my-1 border-t border-line/60" />

            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('chart.tooltip.trigger')}</span>
              <Select
                size="sm"
                value={tooltipTrigger}
                onChange={(v) => onChange({ tooltipTrigger: v as any })}
                options={[
                  { value: 'axis', label: t('chart.tooltip.triggerAxis') },
                  { value: 'item', label: t('chart.tooltip.triggerItem') },
                ]}
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('chart.tooltip.pointer')}</span>
              <Select
                size="sm"
                value={tooltipPointer}
                onChange={(v) => onChange({ tooltipPointer: v as any })}
                options={[
                  { value: 'line', label: t('chart.tooltip.pointerLine') },
                  { value: 'shadow', label: t('chart.tooltip.pointerShadow') },
                  { value: 'cross', label: t('chart.tooltip.pointerCross') },
                  { value: 'none', label: t('chart.tooltip.pointerNone') },
                ]}
              />
            </label>
          </div>
        )}
      </div>

      {/* 4. 网格与边距 (Grid / DataZoom) */}
      <div className="flex flex-col gap-2 rounded border border-line bg-canvas p-2.5">
        <SectionHeader title={t('chart.section.grid')} icon="layout" open={openGrid} onToggle={() => setOpenGrid(!openGrid)} />
        {openGrid && (
          <div className="flex flex-col gap-2 pt-1">
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center justify-between gap-1">
                <span className="shrink-0 whitespace-nowrap text-[11px]">{t('chart.grid.top')}</span>
                <NumberInput size="sm" min={0} max={120} value={gridTop} onChange={(v) => onChange({ gridTop: v ?? 34 })} />
              </label>
              <label className="flex items-center justify-between gap-1">
                <span className="shrink-0 whitespace-nowrap text-[11px]">{t('chart.grid.bottom')}</span>
                <NumberInput size="sm" min={0} max={120} value={gridBottom} onChange={(v) => onChange({ gridBottom: v ?? 30 })} />
              </label>
              <label className="flex items-center justify-between gap-1">
                <span className="shrink-0 whitespace-nowrap text-[11px]">{t('chart.grid.left')}</span>
                <NumberInput size="sm" min={0} max={120} value={gridLeft} onChange={(v) => onChange({ gridLeft: v ?? 44 })} />
              </label>
              <label className="flex items-center justify-between gap-1">
                <span className="shrink-0 whitespace-nowrap text-[11px]">{t('chart.grid.right')}</span>
                <NumberInput size="sm" min={0} max={120} value={gridRight} onChange={(v) => onChange({ gridRight: v ?? (showYAxis2 ? 44 : 24) })} />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-line/60">
              <span className="shrink-0 whitespace-nowrap">{t('chart.grid.dataZoom')}</span>
              <Switch size="sm" checked={showDataZoom} onChange={(checked) => onChange({ showDataZoom: checked })} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function PieChartFields({ chart, onChange }: Omit<FieldsProps, 'kind'>) {
  const { t } = useTranslation('widgets');
  const donut = bool(chart?.donut, true);
  const rose = bool(chart?.rose, false);
  const showLegend = bool(chart?.showLegend, true);
  const showLabel = bool(chart?.showLabel, true);
  const legendPos = typeof chart?.legendPos === 'string' ? chart.legendPos : 'bottom';
  const centerTotal = bool(chart?.centerTotal, false);
  const rounded = bool(chart?.rounded, false);

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('chart.pie.radius')}</span>
        <Select
          size="sm"
          value={donut ? 'donut' : 'pie'}
          onChange={(v) => onChange({ donut: v === 'donut' })}
          options={[
            { value: 'donut', label: t('chart.pie.donut') },
            { value: 'pie', label: t('chart.pie.solid') },
          ]}
        />
      </label>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('chart.pie.rose')}</span>
        <Switch size="sm" checked={rose} onChange={(v) => onChange({ rose: v })} />
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('chart.legend.show')}</span>
        <Switch size="sm" checked={showLegend} onChange={(v) => onChange({ showLegend: v })} />
      </div>

      {showLegend && (
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('chart.legend.pos')}</span>
          <Select
            size="sm"
            value={legendPos}
            onChange={(v) => onChange({ legendPos: v as any })}
            options={[
              { value: 'bottom', label: t('chart.legend.bottom') },
              { value: 'top', label: t('chart.legend.top') },
              { value: 'left', label: t('chart.legend.left') },
              { value: 'right', label: t('chart.legend.right') },
            ]}
          />
        </label>
      )}

      {donut && (
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('chart.pie.centerTotal')}</span>
          <Switch size="sm" checked={centerTotal} onChange={(v) => onChange({ centerTotal: v })} />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1 border-t border-line/60">
        <span className="shrink-0 whitespace-nowrap">{t('chart.pie.label')}</span>
        <Switch size="sm" checked={showLabel} onChange={(v) => onChange({ showLabel: v })} />
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('chart.pie.rounded')}</span>
        <Switch size="sm" checked={rounded} onChange={(v) => onChange({ rounded: v })} />
      </div>
    </div>
  );
}
