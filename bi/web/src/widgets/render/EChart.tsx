/**
 * ECharts 封装（DOC-03 §7.3）：按需注册精简包体；实例生命周期与 ResizeObserver 归这里管。
 * 设计器的缩放由外层 CSS transform 承担，RO 观察到的是逻辑尺寸，不会抖动。
 * option 结构未变时跳过 setOption（M36）：各图表在 Render 体内即时构建 option，
 * 每次渲染都是新对象引用，不拦住的话一次无关改动会让整屏图表逐个重绘。
 */
import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart, GaugeChart, FunnelChart, RadarChart, ScatterChart, TreemapChart, SunburstChart, HeatmapChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  RadarComponent,
  DataZoomComponent,
  VisualMapComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import { isSameOption } from './echartsOption';

// 全局注册精简版（FR-WEB-05 控制包体）；新增图表类型时在此补一行
echarts.use([
  LineChart,
  BarChart,
  PieChart,
  GaugeChart,
  FunnelChart,
  RadarChart,
  ScatterChart,
  TreemapChart,
  SunburstChart,
  HeatmapChart,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  RadarComponent,
  DataZoomComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

export interface EChartProps {
  option: EChartsCoreOption | null;
  className?: string;
  /** 结构性变化（系列数量增减）时用 replaceMerge 清掉旧系列，默认自动平滑替换 series */
  replaceMerge?: string[];
  /** 是否强制全量重置（默认 false，开启增量平滑动画过渡） */
  notMerge?: boolean;
}

export function EChart({ option, className, replaceMerge, notMerge }: EChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const appliedRef = useRef<EChartsCoreOption | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
      appliedRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !option) return;
    if (appliedRef.current && isSameOption(appliedRef.current, option)) return;
    appliedRef.current = option;
    chart.setOption(option, {
      notMerge: notMerge ?? false,
      replaceMerge: replaceMerge ?? ['series'],
      lazyUpdate: true,
    });
  }, [option, replaceMerge, notMerge]);

  return <div ref={containerRef} className={className} />;
}
