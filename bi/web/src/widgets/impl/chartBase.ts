/** 图表组件公共项：ECharts 基础 option 构建（主题取色统一走 charts/theme） */
import type { EChartsCoreOption } from 'echarts/core';
import { getChartTheme, type ScreenThemeMode } from '@/charts/theme';
import type { ChartData } from '../types';

/** 数字格式化：大屏数值列展示用（千分位，最多 2 位小数） */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value);
}

/** 单个系列私有配置（支持折线/柱状混合与绑定不同 Y 轴） */
export interface SeriesItemConfig {
  name?: string;
  type?: 'line' | 'bar';
  yAxisIndex?: 0 | 1;
  smooth?: boolean;
  area?: boolean;
  stack?: string;
  barMaxWidth?: number;
  showLabel?: boolean;
  color?: string;
}

/**
 * option.chart 图表扩展配置（符合 ECharts 直觉体系结构）。
 * 解释坐标轴 (XAxis/YAxis 双轴)、系列 (Series)、图例 (Legend)、提示框 (Tooltip)、网格 (Grid)、缩放 (DataZoom)。
 * 向下兼容原有平铺字段，历史数据零破坏。
 */
export interface ChartExtras {
  // === 1. 坐标轴 (Axis) ===
  /** X 轴类目文字旋转角度 (0~90°) */
  xAxisRotate?: number;
  /** X 轴分割线 */
  xAxisSplitLine?: boolean;
  /** 左 Y 轴名称 */
  valueAxisName?: string;
  /** 左 Y 轴单位 */
  valueAxisUnit?: string;
  /** 左 Y 轴分割线 */
  splitLine?: boolean;
  /** 左 Y 轴分割线类型 */
  splitLineType?: 'dashed' | 'solid';
  /** 是否启用右侧第 2 Y 轴（双轴图） */
  showYAxis2?: boolean;
  /** 右 Y 轴名称 */
  yAxis2Name?: string;
  /** 右 Y 轴单位 */
  yAxis2Unit?: string;
  /** 右 Y 轴分割线 */
  yAxis2SplitLine?: boolean;

  // === 2. 系列与图形 (Series) ===
  /** line：平滑曲线 */
  smooth?: boolean;
  /** line：面积填充 */
  area?: boolean;
  /** line：拐点标记大小 (0~16px, 0=无拐点) */
  symbolSize?: number;
  /** bar：堆叠模式 */
  stack?: boolean;
  /** bar：横向条形 */
  horizontal?: boolean;
  /** bar：柱条最大宽度 */
  barMaxWidth?: number;
  /** 圆角风格：bar 条圆角（横向端部圆头/纵向顶部圆角），pie 扇区圆角 */
  rounded?: boolean;
  /** 通用：数据数值标签开关 */
  showDataLabel?: boolean;
  /** 通用：数值标签位置 */
  dataLabelPos?: 'top' | 'inside' | 'bottom' | 'right';
  /** 多系列明细配置列表 */
  seriesConfigs?: SeriesItemConfig[];

  // === 3. 图例与提示 (Legend / Tooltip) ===
  /** 显示图例 */
  showLegend?: boolean;
  /** 图例位置 */
  legendPos?: 'top' | 'bottom' | 'left' | 'right';
  /** 图例排列方式 */
  legendOrient?: 'horizontal' | 'vertical';
  /** 提示框触发方式 */
  tooltipTrigger?: 'axis' | 'item';
  /** 提示框指示器类型 */
  tooltipPointer?: 'line' | 'shadow' | 'cross' | 'none';

  // === 4. 网格与缩放 (Grid / DataZoom) ===
  /** 网格上边距 (px) */
  gridTop?: number;
  /** 网格下边距 (px) */
  gridBottom?: number;
  /** 网格左边距 (px) */
  gridLeft?: number;
  /** 网格右边距 (px) */
  gridRight?: number;
  /** 滚动缩放条（数据点多时拖动查看） */
  showDataZoom?: boolean;

  // === 5. 饼图特有 (Pie Extras) ===
  /** pie：环形（false=实心饼） */
  donut?: boolean;
  /** pie：南丁格尔玫瑰 */
  rose?: boolean;
  /** pie：扇区标签 */
  showLabel?: boolean;
  /** pie：中心显示数值总计（环形图中央总计，如「12,847」） */
  centerTotal?: boolean;
}

/** 图例位置 → ECharts legend 布局键（M56：line/bar/pie/gauge/funnel/radar 共用一套语义） */
export function legendLayout(legendPos: string): Record<string, unknown> {
  switch (legendPos) {
    case 'top':
      return { top: 4, left: 'center' };
    case 'left':
      return { left: 4, top: 'middle', orient: 'vertical' };
    case 'right':
      return { right: 4, top: 'middle', orient: 'vertical' };
    default:
      return { bottom: 0, left: 'center' };
  }
}

/** 图例位置下拉选项（配置面板共享） */
export const LEGEND_POS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'top', label: '顶部' },
  { value: 'bottom', label: '底部' },
  { value: 'left', label: '左侧' },
  { value: 'right', label: '右侧' },
];

/** 统一 ECharts 动画五件套（M56：自拼 option 的 gauge/funnel/radar 与公共构造共用同一节奏） */
export function seriesAnimation(): Record<string, unknown> {
  return {
    animation: true,
    animationDuration: 600,
    animationDurationUpdate: 600,
    animationEasing: 'cubicOut',
    animationEasingUpdate: 'cubicInOut',
  };
}

const bool = (v: unknown, dflt: boolean): boolean => (typeof v === 'boolean' ? v : dflt);

/** 从 option.chart 段解析扩展配置（容错任意 JSON 并给出合理默认值） */
export function parseChartExtras(chart: unknown): Required<ChartExtras> {
  const c = (chart && typeof chart === 'object' ? chart : {}) as Record<string, unknown>;
  const pos = ['top', 'bottom', 'left', 'right'].includes(String(c.legendPos))
    ? (c.legendPos as ChartExtras['legendPos'])
    : 'top';

  const labelPos = ['top', 'inside', 'bottom', 'right'].includes(String(c.dataLabelPos))
    ? (c.dataLabelPos as ChartExtras['dataLabelPos'])
    : 'top';

  const pointer = ['line', 'shadow', 'cross', 'none'].includes(String(c.tooltipPointer))
    ? (c.tooltipPointer as ChartExtras['tooltipPointer'])
    : 'line';

  const orient = ['horizontal', 'vertical'].includes(String(c.legendOrient))
    ? (c.legendOrient as ChartExtras['legendOrient'])
    : (pos === 'left' || pos === 'right' ? 'vertical' : 'horizontal');

  return {
    xAxisRotate: typeof c.xAxisRotate === 'number' ? Math.max(0, Math.min(90, c.xAxisRotate)) : 0,
    xAxisSplitLine: bool(c.xAxisSplitLine, false),
    valueAxisName: typeof c.valueAxisName === 'string' ? c.valueAxisName : '',
    valueAxisUnit: typeof c.valueAxisUnit === 'string' ? c.valueAxisUnit : '',
    splitLine: bool(c.splitLine, true),
    splitLineType: c.splitLineType === 'solid' ? 'solid' : 'dashed',
    showYAxis2: bool(c.showYAxis2, false),
    yAxis2Name: typeof c.yAxis2Name === 'string' ? c.yAxis2Name : '',
    yAxis2Unit: typeof c.yAxis2Unit === 'string' ? c.yAxis2Unit : '',
    yAxis2SplitLine: bool(c.yAxis2SplitLine, false),

    smooth: bool(c.smooth, false),
    area: bool(c.area, false),
    symbolSize: typeof c.symbolSize === 'number' ? Math.max(0, Math.min(16, c.symbolSize)) : 5,
    stack: bool(c.stack, false),
    horizontal: bool(c.horizontal, false),
    barMaxWidth: typeof c.barMaxWidth === 'number' ? Math.max(4, Math.min(80, c.barMaxWidth)) : 28,
    rounded: bool(c.rounded, false),
    showDataLabel: bool(c.showDataLabel, false),
    dataLabelPos: labelPos ?? 'top',
    seriesConfigs: Array.isArray(c.seriesConfigs) ? (c.seriesConfigs as SeriesItemConfig[]) : [],

    showLegend: bool(c.showLegend, true),
    legendPos: pos ?? 'top',
    legendOrient: orient ?? 'horizontal',
    tooltipTrigger: c.tooltipTrigger === 'item' ? 'item' : 'axis',
    tooltipPointer: pointer ?? 'line',

    gridTop: typeof c.gridTop === 'number' ? c.gridTop : 34,
    gridBottom: typeof c.gridBottom === 'number' ? c.gridBottom : 30,
    gridLeft: typeof c.gridLeft === 'number' ? c.gridLeft : 44,
    gridRight: typeof c.gridRight === 'number' ? c.gridRight : (c.showYAxis2 ? 44 : 24),
    showDataZoom: bool(c.showDataZoom, false),

    donut: bool(c.donut, false),
    rose: bool(c.rose, false),
    showLabel: bool(c.showLabel, true),
    centerTotal: bool(c.centerTotal, false),
  };
}

/** scatter 散点大小钳制（2~40px，缺省 12）：line/bar 的 symbolSize 是「拐点 0~16px」，语义不同故单独钳制 */
export function scatterSymbolSize(chart: unknown): number {
  const c = (chart && typeof chart === 'object' ? chart : {}) as Record<string, unknown>;
  return typeof c.symbolSize === 'number' ? Math.max(2, Math.min(40, Math.round(c.symbolSize))) : 12;
}

/** line/bar/scatter 公共 option：类目轴 + 双 Y 轴 + 系列色板 + 网格留白；extras 解释 chart 段 */
export function buildSeriesOption(
  data: Extract<ChartData, { kind: 'series' }>,
  mode: ScreenThemeMode,
  kind: 'line' | 'bar' | 'scatter',
  chart?: unknown,
): EChartsCoreOption {
  const theme = getChartTheme(mode);
  const ex = parseChartExtras(chart);
  const horizontal = kind === 'bar' && ex.horizontal;
  const legendPos = ex.legendPos ?? 'top';

  const categoryAxis = {
    type: 'category' as const,
    data: data.categories,
    axisLine: { lineStyle: { color: theme.axisLine } },
    axisTick: { show: false },
    axisLabel: {
      color: theme.subText_color,
      fontSize: 12,
      rotate: ex.xAxisRotate,
    },
    splitLine: {
      show: ex.xAxisSplitLine,
      lineStyle: { color: theme.splitLine, type: 'dashed' as const },
    },
  };

  const formatAxisLabel = (unit?: string) => {
    if (!unit) return undefined;
    return `{value}${unit}`;
  };

  const primaryValueAxis = {
    type: 'value' as const,
    name: ex.valueAxisName || undefined,
    nameTextStyle: { color: theme.subText_color, fontSize: 11 },
    axisLine: { show: false },
    splitLine: {
      show: ex.splitLine,
      lineStyle: {
        color: theme.splitLine,
        type: ex.splitLineType,
      },
    },
    axisLabel: {
      color: theme.subText_color,
      fontSize: 12,
      formatter: formatAxisLabel(ex.valueAxisUnit),
    },
  };

  const secondaryValueAxis = ex.showYAxis2
    ? {
        type: 'value' as const,
        name: ex.yAxis2Name || undefined,
        nameTextStyle: { color: theme.subText_color, fontSize: 11 },
        axisLine: { show: false },
        splitLine: {
          show: ex.yAxis2SplitLine,
          lineStyle: {
            color: theme.splitLine,
            type: 'dashed' as const,
          },
        },
        axisLabel: {
          color: theme.subText_color,
          fontSize: 12,
          formatter: formatAxisLabel(ex.yAxis2Unit),
        },
      }
    : undefined;

  const yAxes = secondaryValueAxis ? [primaryValueAxis, secondaryValueAxis] : primaryValueAxis;


  const globalLabelConfig = ex.showDataLabel
    ? {
        show: true,
        position: horizontal ? 'right' : ex.dataLabelPos,
        color: theme.textColor,
        fontSize: 11,
      }
    : { show: false };

  const series = data.series.map((s, idx) => {
    const sConf = ex.seriesConfigs?.[idx];
    const seriesType = sConf?.type || kind;
    const yAxisIndex = sConf?.yAxisIndex ?? (idx > 0 && ex.showYAxis2 && idx === data.series.length - 1 ? 1 : 0);
    const isSmooth = sConf?.smooth ?? ex.smooth;
    const isArea = sConf?.area ?? ex.area;
    const stackGroup = sConf?.stack || (ex.stack ? 'total' : undefined);
    const barWidth = sConf?.barMaxWidth || ex.barMaxWidth;

    if (seriesType === 'scatter') {
      return {
        type: 'scatter',
        name: s.name,
        data: s.data,
        symbolSize: scatterSymbolSize(chart),
        label: globalLabelConfig,
        itemStyle: { opacity: 0.85 },
      };
    }

    if (seriesType === 'line') {
      return {
        type: 'line',
        name: s.name,
        data: s.data,
        yAxisIndex: ex.showYAxis2 ? yAxisIndex : 0,
        smooth: isSmooth,
        symbol: ex.symbolSize === 0 ? 'none' : 'circle',
        symbolSize: ex.symbolSize,
        lineStyle: { width: 2.5 },
        label: globalLabelConfig,
        ...(isArea ? { areaStyle: { opacity: 0.22 } } : {}),
        ...(sConf?.color ? { itemStyle: { color: sConf.color } } : {}),
      };
    }

    return {
      type: 'bar',
      name: s.name,
      data: s.data,
      yAxisIndex: ex.showYAxis2 ? yAxisIndex : 0,
      barMaxWidth: barWidth,
      label: globalLabelConfig,
      // 圆角风格：横向条端部圆头、纵向条顶部圆角
      ...(ex.rounded
        ? { itemStyle: { borderRadius: horizontal ? [0, 14, 14, 0] : [8, 8, 0, 0], ...(sConf?.color ? { color: sConf.color } : {}) } }
        : sConf?.color ? { itemStyle: { color: sConf.color } } : {}),
      ...(stackGroup ? { stack: stackGroup } : {}),
    };
  });

  const option: Record<string, unknown> = {
    ...seriesAnimation(),
    grid: {
      left: ex.gridLeft,
      right: ex.gridRight,
      top: ex.gridTop,
      bottom: ex.showDataZoom ? Math.max(48, ex.gridBottom + 16) : ex.gridBottom,
      containLabel: true,
    },
    tooltip: {
      trigger: ex.tooltipTrigger,
      axisPointer: {
        type: ex.tooltipPointer === 'none' ? undefined : ex.tooltipPointer,
        shadowStyle: { color: 'rgba(77, 208, 225, 0.08)' },
      },
      backgroundColor: theme.tooltipBg,
      borderColor: theme.tooltipBorder,
      textStyle: { color: theme.textColor, fontSize: 12 },
    },
    legend: {
      show: ex.showLegend,
      orient: ex.legendOrient,
      ...legendLayout(legendPos),
      textStyle: { color: theme.textColor, fontSize: 12 },
      itemWidth: 14,
      itemHeight: 8,
    },
    ...(horizontal
      ? { xAxis: primaryValueAxis, yAxis: { ...categoryAxis, inverse: true } }
      : { xAxis: categoryAxis, yAxis: yAxes }),
    color: theme.palette,
    series,
  };

  if (ex.showDataZoom && !horizontal) {
    option.dataZoom = [
      { type: 'inside' },
      {
        type: 'slider',
        height: 14,
        bottom: 6,
        textStyle: { color: theme.subText_color, fontSize: 10 },
      },
    ];
  }

  return option as EChartsCoreOption;
}

/** pie 公共 option */
export function buildPieOption(
  data: Extract<ChartData, { kind: 'items' }>,
  mode: ScreenThemeMode,
  chart?: unknown,
): EChartsCoreOption {
  const theme = getChartTheme(mode);
  const ex = parseChartExtras(chart);
  const legendPos = ex.legendPos ?? 'top';


  const total = data.items.reduce((sum, item) => sum + (Number(item.value) || 0), 0);

  const pieSeries: Record<string, unknown> = {
    type: 'pie',
    data: data.items,
    radius: ex.donut ? ['48%', '72%'] : '70%',
    center: ['50%', '55%'],
    roseType: ex.rose ? 'radius' : false,
    itemStyle: ex.rounded ? { borderRadius: 6 } : {},
    label: {
      show: ex.showLabel,
      color: theme.textColor,
      fontSize: 11,
      formatter: '{b}: {c}',
    },
    labelLine: { show: ex.showLabel, lineStyle: { color: theme.splitLine } },
  };

  const option: Record<string, unknown> = {
    animation: true,
    animationDuration: 600,
    animationDurationUpdate: 600,
    animationEasing: 'cubicOut' as const,
    animationEasingUpdate: 'cubicInOut' as const,
    tooltip: {
      trigger: 'item',
      backgroundColor: theme.tooltipBg,
      borderColor: theme.tooltipBorder,
      textStyle: { color: theme.textColor, fontSize: 12 },
    },
    legend: {
      show: ex.showLegend,
      orient: ex.legendOrient,
      ...legendLayout(legendPos),
      textStyle: { color: theme.textColor, fontSize: 12 },
    },
    color: theme.palette,
    series: [pieSeries],
  };

  // 中心总计文案（环形图开启时）
  if (ex.donut && ex.centerTotal) {
    option.graphic = {
      type: 'text',
      left: 'center',
      top: '52%',
      style: {
        text: `总计\n${formatNumber(total)}`,
        textAlign: 'center',
        fill: theme.textColor,
        fontSize: 13,
        fontWeight: 'bold',
        lineHeight: 18,
      },
    };
  }

  return option as EChartsCoreOption;
}

/** 热力图私有配置（option.chart 段，M61） */
export interface HeatmapChartExtras {
  /** 单元格显示数值 */
  showValue?: boolean;
  /** 色带低值色（默认按主题取深/浅底） */
  colorLow?: string;
  /** 色带高值色 */
  colorHigh?: string;
  /** Y 轴反向（首类目在顶部） */
  yReverse?: boolean;
  /** 单元格描边宽度 px（0~4，缺省 1） */
  cellBorder?: number;
}

/** 色带端点色：仅接受 hex，否则回落主题默认（防止脏数据写坏 visualMap） */
const safeHex = (v: unknown, dflt: string): string =>
  typeof v === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v) ? v : dflt;

/** heatmap 公共 option：二维类目轴 + visualMap 连续色带 + 数值标签（M61） */
export function buildHeatOption(
  data: Extract<ChartData, { kind: 'heat' }>,
  mode: ScreenThemeMode,
  chart?: unknown,
): EChartsCoreOption {
  const theme = getChartTheme(mode);
  const ex = (chart && typeof chart === 'object' ? chart : {}) as HeatmapChartExtras;
  const cellBorder = typeof ex.cellBorder === 'number' ? Math.max(0, Math.min(4, Math.round(ex.cellBorder))) : 1;
  const low = safeHex(ex.colorLow, mode === 'light' ? '#dce9f7' : '#0b2a4a');
  const high = safeHex(ex.colorHigh, '#22c55e');

  const values = data.cells.map((c) => c.value);
  const minValue = values.length ? Math.min(...values) : 0;
  const maxValue = values.length ? Math.max(...values) : 1;

  const catAxis = (cats: string[]) => ({
    type: 'category' as const,
    data: cats,
    boundaryGap: true,
    splitArea: { show: true },
    axisLine: { lineStyle: { color: theme.axisLine } },
    axisTick: { show: false },
    axisLabel: { color: theme.subText_color, fontSize: 10 },
  });

  return {
    ...seriesAnimation(),
    grid: { left: 56, right: 24, top: 24, bottom: 56, containLabel: true },
    tooltip: {
      position: 'top',
      backgroundColor: theme.tooltipBg,
      borderColor: theme.tooltipBorder,
      textStyle: { color: theme.textColor, fontSize: 12 },
    },
    xAxis: catAxis(data.xCats),
    yAxis: { ...catAxis(data.yCats), inverse: ex.yReverse === true },
    visualMap: {
      type: 'continuous',
      min: minValue,
      max: maxValue === minValue ? minValue + 1 : maxValue,
      calculable: true,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      itemWidth: 12,
      itemHeight: 90,
      textStyle: { color: theme.subText_color, fontSize: 10 },
      inRange: { color: [low, high] },
    },
    series: [
      {
        type: 'heatmap',
        name: '数值',
        data: data.cells.map((c) => ({ value: [c.x, c.y, c.value] })),
        label: {
          show: ex.showValue === true,
          color: theme.textColor,
          fontSize: 9,
          formatter: (p: { value?: unknown }) => {
            const arr = Array.isArray(p.value) ? (p.value as number[]) : [];
            return String(arr[2] ?? '');
          },
        },
        itemStyle: { borderColor: theme.tooltipBg, borderWidth: cellBorder },
        emphasis: { itemStyle: { borderColor: theme.textColor, borderWidth: 1 } },
      },
    ],
  } as EChartsCoreOption;
}

/** 数值坐标轴散点 option（M61）：双 value 轴 + 真数值点位 */
export function buildPointScatterOption(
  data: Extract<ChartData, { kind: 'point' }>,
  mode: ScreenThemeMode,
  chart?: unknown,
): EChartsCoreOption {
  const theme = getChartTheme(mode);
  const ex = parseChartExtras(chart);
  const symbolSize = scatterSymbolSize(chart);
  const legendPos = ex.legendPos ?? 'top';

  const axis = (name: string) => ({
    type: 'value' as const,
    name,
    nameTextStyle: { color: theme.subText_color, fontSize: 11 },
    axisLine: { lineStyle: { color: theme.axisLine } },
    axisTick: { show: false },
    splitLine: { show: ex.splitLine, lineStyle: { color: theme.splitLine, type: ex.splitLineType } },
    axisLabel: { color: theme.subText_color, fontSize: 11 },
  });

  return {
    ...seriesAnimation(),
    grid: { left: ex.gridLeft, right: ex.gridRight, top: ex.gridTop, bottom: ex.gridBottom, containLabel: true },
    tooltip: {
      trigger: ex.tooltipTrigger,
      formatter: (p: unknown) => {
        const it = p as { seriesName?: string; value?: unknown };
        const arr = Array.isArray(it.value) ? (it.value as number[]) : [];
        return `${it.seriesName ?? ''}<br/>${arr[0]} , ${arr[1]}`;
      },
      backgroundColor: theme.tooltipBg,
      borderColor: theme.tooltipBorder,
      textStyle: { color: theme.textColor, fontSize: 12 },
    },
    legend: { show: ex.showLegend, orient: ex.legendOrient, ...legendLayout(legendPos), textStyle: { color: theme.textColor, fontSize: 12 } },
    xAxis: axis(data.xName),
    yAxis: axis(data.yName),
    color: theme.palette,
    series: data.groups.map((g) => ({
      type: 'scatter',
      name: g.name,
      data: g.points,
      symbolSize,
      itemStyle: { opacity: 0.85 },
    })),
  } as EChartsCoreOption;
}
