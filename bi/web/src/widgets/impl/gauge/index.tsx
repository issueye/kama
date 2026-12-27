/**
 * 仪表盘组件（gauge）：展示指标达成率、利用率、CPU负载等计量数据。
 * M20：接入 screen 主题取色、补 loading/error/empty 三态、进度条宽/指针/刻度标签可配。
 */
import { useTranslation } from 'react-i18next';
import { EChart } from '../../render/EChart';
import { seriesAnimation } from '../chartBase';
import { getChartTheme } from '@/charts/theme';
import type { WidgetDef } from '../../types';
import { EmptyHint, ErrorHint, LoadingHint } from '../line';
import { ColorInput } from 'chestnut';

export interface GaugeOption {
  min?: number;
  max?: number;
  unit?: string;
  color?: string;
  splitNumber?: number;
  /** 进度环宽度 px（6~40） */
  progressWidth?: number;
  /** 是否显示指针 */
  showPointer?: boolean;
  /** 是否显示刻度数值 */
  showAxisLabel?: boolean;
  /** 历史形状预设（M12）：semi=220°；M13 起由 arcDegrees 取代，仅兼容存量数据 */
  shape?: 'full' | 'semi';
  /** 弧度（度，90~360，缺省 270）：endAngle = 225 - arcDegrees */
  arcDegrees?: number;
  /** 环半径百分比（60~95，缺省 85） */
  radius?: number;
  /** 圆头端点（进度与轴线 lineCap round） */
  roundCap?: boolean;
  /** 渐变进度环（color2 → color） */
  gradient?: boolean;
  /** 渐变副色（gradient=true 时生效） */
  color2?: string;
  /** 中心显示数据标签（stat 的 label，如「综合满意度」） */
  showLabel?: boolean;
}

/** 弧度钳制（90~360，缺省 270；历史 semi 映射 220） */
export function clampArcDegrees(v: unknown, legacyShape?: unknown): number {
  const n = Number(v);
  const base = Number.isFinite(n) && n > 0 ? n : legacyShape === 'semi' ? 220 : 270;
  return Math.min(360, Math.max(90, Math.round(base)));
}

/** 环半径钳制（60~95%，缺省 85） */
export function clampGaugeRadius(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(95, Math.max(60, Math.round(n))) : 85;
}

export const gaugeDef: WidgetDef = {
  type: 'gauge',
  label: '仪表盘',
  icon: 'circle-dot',
  group: 'chart',
  size: { w: 320, h: 260 },
  slots: [{ key: 'valueField', label: '度量数值 (jsonPath)', control: 'single' }],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      min: 0,
      max: 100,
      unit: '%',
      color: '#4dd0e1',
      splitNumber: 5,
      progressWidth: 12,
      showPointer: true,
      showAxisLabel: true,
      // M53 defaults 补全：以下键此前仅靠渲染兜底，defaults 未显式声明
      arcDegrees: 270,
      radius: 85,
      roundCap: false,
      gradient: false,
      color2: '#22c55e',
      showLabel: false,
    },
    dataConfig: { kind: 'static', value: { label: '仪表盘', value: 72, unit: '%' } },
  }),
  Render: ({ widget, data, theme, loading, error }) => {
    if (error) return <ErrorHint message={error} />;
    if (loading) return <LoadingHint />;

    const opt = (widget.option ?? {}) as GaugeOption;
    const min = opt.min ?? 0;
    const max = opt.max ?? 100;
    const unit = opt.unit ?? '%';
    const color = opt.color ?? '#4dd0e1';
    const progressWidth = Math.min(40, Math.max(6, Number(opt.progressWidth) || 12));
    const showPointer = opt.showPointer !== false;
    const showAxisLabel = opt.showAxisLabel !== false;
    const arcDegrees = clampArcDegrees(opt.arcDegrees, opt.shape);
    const gaugeRadius = clampGaugeRadius(opt.radius);
    // 低弧布局：弧度 ≤220° 时圆心下移、数值居弧内、标签居下（弧形评分布局）
    const lowArc = arcDegrees <= 220;
    const roundCap = opt.roundCap === true;
    const gradient = opt.gradient === true;
    const color2 = typeof opt.color2 === 'string' && opt.color2 ? opt.color2 : '#22c55e';
    const showLabel = opt.showLabel === true;

    const t = getChartTheme(theme);

    let currentVal: number | null = null;
    let labelText = '';
    if (data.kind === 'stat') {
      currentVal = typeof data.value === 'number' ? data.value : Number(data.value) || 0;
      labelText = typeof data.label === 'string' ? data.label : '';
    } else if (widget.dataConfig.kind === 'static') {
      const v = widget.dataConfig.value as { value?: number | string; label?: string };
      currentVal = Number(v?.value) || 0;
      labelText = typeof v?.label === 'string' ? v.label : '';
    } else {
      // 绑定数据集但未取到 stat 形态（空行/映射缺失）
      return <EmptyHint />;
    }
    if (Number.isNaN(currentVal)) currentVal = 0;

    // 渐变进度：color2 → color（对角线性渐变）
    const progressColor = gradient
      ? { type: 'linear', x: 0, y: 0, x2: 1, y2: 1, colorStops: [
          { offset: 0, color: color2 },
          { offset: 1, color },
        ] }
      : color;

    const echartsOption = {
      ...seriesAnimation(),
      series: [
        {
          type: 'gauge',
          min,
          max,
          splitNumber: opt.splitNumber ?? 5,
          // 弧度自由度数：endAngle = 225 - arcDegrees（270°=默认整表盘，220°=半圆，90°~360°任意）
          startAngle: 225,
          endAngle: 225 - arcDegrees,
          radius: `${gaugeRadius}%`,
          center: ['50%', lowArc ? '66%' : '55%'],
          progress: {
            show: true,
            width: progressWidth,
            roundCap,
            itemStyle: { color: progressColor },
          },
          axisLine: {
            roundCap,
            lineStyle: {
              width: progressWidth,
              color: [[1, theme === 'light' ? 'rgba(46, 70, 104, 0.14)' : 'rgba(255, 255, 255, 0.1)']],
            },
          },
          axisTick: {
            show: true,
            distance: -(progressWidth + 8),
            lineStyle: { color: t.splitLine, width: 1 },
          },
          splitLine: {
            show: true,
            distance: -(progressWidth + 12),
            length: 8,
            lineStyle: { color: t.axisLine, width: 2 },
          },
          axisLabel: {
            show: showAxisLabel,
            distance: -(progressWidth + 2),
            color: t.subText_color,
            fontSize: 10,
          },
          pointer: {
            show: showPointer,
            length: '60%',
            width: 4,
            itemStyle: { color },
          },
          anchor: {
            show: showPointer,
            showAbove: true,
            size: 10,
            itemStyle: { color, borderColor: theme === 'light' ? '#ffffff' : '#0b1a33', borderWidth: 2 },
          },
          title: {
            show: showLabel && labelText !== '',
            offsetCenter: [0, lowArc ? '42%' : '92%'],
            color: t.subText_color,
            fontSize: 12,
          },
          detail: {
            valueAnimation: true,
            fontSize: lowArc ? 30 : 22,
            offsetCenter: [0, lowArc ? '8%' : '70%'],
            color: t.textColor,
            formatter: `{value}${unit}`,
          },
          data: [{ value: currentVal, name: labelText }],
        },
      ],
    };

    return <EChart option={echartsOption} className="h-full w-full" />;
  },
  Config: ({ widget, onChange }) => {
    const { t } = useTranslation('widgets');
    const opt = (widget.option ?? {}) as GaugeOption;

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('gauge.config.min')}</span>
          <input
            type="number"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={opt.min ?? 0}
            onChange={(e) => onChange({ min: Number(e.target.value) || 0 })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('gauge.config.max')}</span>
          <input
            type="number"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={opt.max ?? 100}
            onChange={(e) => onChange({ max: Number(e.target.value) || 100 })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('chart.axis.unit')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            placeholder="%"
            value={opt.unit ?? '%'}
            onChange={(e) => onChange({ unit: e.target.value })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('gauge.config.splitNumber')}</span>
          <input
            type="number"
            min={2}
            max={20}
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={opt.splitNumber ?? 5}
            onChange={(e) => onChange({ splitNumber: Math.min(20, Math.max(2, Number(e.target.value) || 5)) })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('gauge.config.progressWidth')}</span>
          <input
            type="number"
            min={6}
            max={40}
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={opt.progressWidth ?? 12}
            onChange={(e) => onChange({ progressWidth: Math.min(40, Math.max(6, Number(e.target.value) || 12)) })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('gauge.config.color')}</span>
          <ColorInput
                      value={opt.color}
                      defaultValue="#4dd0e1"
                      onChange={(v) => onChange({ color: v })}
                      className="w-40"
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('gauge.config.arcDegrees')}</span>
          <input
            type="number"
            min={90}
            max={360}
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={clampArcDegrees(opt.arcDegrees, opt.shape)}
            onChange={(e) => onChange({ arcDegrees: clampArcDegrees(e.target.value) })}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('gauge.config.radius')}</span>
          <input
            type="number"
            min={60}
            max={95}
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={clampGaugeRadius(opt.radius)}
            onChange={(e) => onChange({ radius: clampGaugeRadius(e.target.value) })}
          />
        </label>

        {opt.gradient === true ? (
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('gauge.config.color2')}</span>
            <ColorInput
                          value={opt.color2}
                          defaultValue="#22c55e"
                          onChange={(v) => onChange({ color2: v })}
                          className="w-40"
            />
          </label>
        ) : null}

        <div className="flex flex-col gap-2 pt-1">
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('gauge.config.roundCap')}</span>
            <input type="checkbox" checked={opt.roundCap === true} onChange={(e) => onChange({ roundCap: e.target.checked })} />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('gauge.config.gradient')}</span>
            <input type="checkbox" checked={opt.gradient === true} onChange={(e) => onChange({ gradient: e.target.checked })} />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('gauge.config.showLabel')}</span>
            <input type="checkbox" checked={opt.showLabel === true} onChange={(e) => onChange({ showLabel: e.target.checked })} />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('gauge.config.showPointer')}</span>
            <input type="checkbox" checked={opt.showPointer !== false} onChange={(e) => onChange({ showPointer: e.target.checked })} />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('gauge.config.showAxisLabel')}</span>
            <input type="checkbox" checked={opt.showAxisLabel !== false} onChange={(e) => onChange({ showAxisLabel: e.target.checked })} />
          </label>
        </div>
      </div>
    );
  },
};
