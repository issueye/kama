/**
 * stat-card 复合趋势指标卡组件（开箱即用复合指标卡）。
 * 一站式集成：主标题 + 状态图标 + 核心大数值 + 同环比涨跌徽章 + 底部微型 Sparkline 趋势图。
 * 使用 SVG 轻量渲染 Sparkline 微图，性能极高，无 ECharts 实例开销。
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from 'chestnut';
import { ColorInput, CountNumber, Field, Input, Select, Switch } from 'chestnut';
import type { StaticStatCardValue } from '@/types/widget';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';

export interface StatCardOption {
  icon?: string;
  iconColor?: string;
  trendType?: 'area' | 'line' | 'bar';
  trendColor?: string;
  compareLabel?: string;
  unit?: string;
  prefix?: string;
  decimals?: number;
  reverseCompareColor?: boolean;
}

const DEFAULT_CARD_OPT: StatCardOption = {
  icon: 'chart',
  iconColor: '#4dd0e1',
  trendType: 'area',
  trendColor: '#4dd0e1',
  compareLabel: '较昨日',
  unit: '人次',
  prefix: '',
  decimals: 0,
  reverseCompareColor: false,
};

export const statCardDef: WidgetDef = {
  type: 'stat-card',
  label: '复合指标卡',
  icon: 'stat',
  group: 'text',
  size: { w: 300, h: 140 },
  slots: [
    { key: 'valueField', control: 'single', label: '核心数值列' },
    { key: 'labelField', control: 'single', label: '指标名列（可选）' },
    { key: 'compareField', control: 'single', label: '同环比列（可选）' },
    { key: 'trendField', control: 'single', label: '趋势序列列（可选）' },
  ],
  defaults: () => ({
    option: {
      ...DEFAULT_CARD_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: {
        bgColor: 'rgba(15, 23, 42, 0.65)',
        borderRadius: 8,
        borderWidth: 1,
        borderColor: 'rgba(77, 208, 225, 0.25)',
        opacity: 1,
        padding: 12,
      },
    },
    dataConfig: {
      kind: 'static',
      value: {
        label: '今日门诊接诊量',
        value: 12840,
        unit: '人次',
        compare: 8.6,
        trend: [65, 80, 72, 90, 85, 110, 128],
      } as StaticStatCardValue,
    },
  }),
  Render: StatCardRender,
  Config: StatCardConfig,
};

function StatCardRender({ widget, data, theme }: WidgetRenderProps) {
  const opt: StatCardOption = {
    ...DEFAULT_CARD_OPT,
    ...(widget.option as StatCardOption),
  };

  const statData =
    data.kind === 'stat'
      ? data
      : {
          label: '指标标题',
          value: 0,
          unit: opt.unit || '',
          compare: undefined,
          trend: [10, 20, 15, 30, 25, 40],
        };

  const label = statData.label || '指标项';
  const unit = statData.unit || opt.unit || '';
  const compare = statData.compare;
  const trend = statData.trend ?? [20, 35, 28, 45, 52, 60, 75];

  // 涨跌色彩逻辑
  const isUp = typeof compare === 'number' && compare >= 0;
  const isPositiveGood = !opt.reverseCompareColor;
  const badgeColorCls =
    compare === undefined
      ? ''
      : isUp
        ? isPositiveGood
          ? 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30'
          : 'text-rose-400 bg-rose-500/15 border-rose-500/30'
        : isPositiveGood
          ? 'text-rose-400 bg-rose-500/15 border-rose-500/30'
          : 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30';

  const trendColor = opt.trendColor || '#4dd0e1';

  return (
    <div className="flex h-full w-full flex-col justify-between select-none overflow-hidden font-sans">
      {/* 顶部：标题 + 图标 */}
      <div className="flex items-center justify-between gap-2 shrink-0">
        <span className="truncate text-xs font-medium" style={{ color: 'rgb(var(--screen-text, 230 237 247))' }} title={label}>
          {label}
        </span>
        {opt.icon ? (
          <div
            className="flex size-6 shrink-0 items-center justify-center rounded-md border border-white/10"
            style={{ backgroundColor: `${opt.iconColor || '#4dd0e1'}22`, color: opt.iconColor || '#4dd0e1' }}
          >
            <Icon name={opt.icon} size={14} />
          </div>
        ) : null}
      </div>

      {/* 中部：核心数值 + 同环比 */}
      <div className="flex items-baseline justify-between gap-2 my-1 shrink-0">
        <div className="flex items-baseline gap-1 min-w-0">
          {opt.prefix ? (
            <span className="text-xs font-medium" style={{ color: 'rgb(var(--screen-text-sub, 143 163 191))' }}>{opt.prefix}</span>
          ) : null}
          {/* 数值滚动：countup.js 组件化封装，文本由库接管 */}
          <CountNumber
            value={statData.value}
            decimalPlaces={opt.decimals ?? 0}
            separator=","
            duration={0.8}
            className="truncate text-2xl font-bold tracking-tight text-white font-mono leading-none"
          />
          {unit ? (
            <span className="ml-0.5 text-xs" style={{ color: 'rgb(var(--screen-text-sub, 143 163 191))' }}>{unit}</span>
          ) : null}
        </div>

        {compare !== undefined ? (
          <div className="flex flex-col items-end shrink-0">
            <span
              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-mono font-medium border ${badgeColorCls}`}
            >
              <span>{isUp ? '▲' : '▼'}</span>
              <span>{Math.abs(compare).toFixed(1)}%</span>
            </span>
            {opt.compareLabel ? (
              <span className="mt-0.5 origin-right scale-90 text-10" style={{ color: 'rgb(var(--screen-text-sub, 143 163 191))' }}>
                {opt.compareLabel}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 底部：Sparkline 微趋势 */}
      <div className="h-9 w-full shrink-0 relative mt-auto pt-1">
        <SparklineView data={trend} type={opt.trendType || 'area'} color={trendColor} theme={theme} />
      </div>
    </div>
  );
}

function SparklineView({
  data,
  type,
  color,
}: {
  data: number[];
  type: 'area' | 'line' | 'bar';
  color: string;
  theme: 'dark' | 'light';
}) {
  const points = useMemo(() => {
    if (!data || data.length === 0) return [];
    return data;
  }, [data]);

  if (points.length < 2) return null;

  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;

  const width = 280;
  const height = 32;
  const padY = 3;

  if (type === 'bar') {
    const barWidth = (width / points.length) * 0.65;
    const step = width / points.length;

    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible" preserveAspectRatio="none">
        {points.map((val, i) => {
          const barH = Math.max(2, ((val - min) / range) * (height - padY * 2));
          const x = i * step + (step - barWidth) / 2;
          const y = height - padY - barH;
          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={barWidth}
              height={barH}
              rx={1.5}
              fill={color}
              opacity={i === points.length - 1 ? 1 : 0.65}
            />
          );
        })}
      </svg>
    );
  }

  // 折线与面积图
  const coords = points.map((val, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = height - padY - ((val - min) / range) * (height - padY * 2);
    return { x, y };
  });

  const linePath = coords.reduce((acc, pt, i) => (i === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`), '');
  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  const gradId = `spark-grad-${Math.random().toString(36).slice(2, 7)}`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible" preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.45" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {type === 'area' ? <path d={areaPath} fill={`url(#${gradId})`} /> : null}

      <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

      {/* 终点高亮指示小圆点 */}
      {(() => {
        const last = coords[coords.length - 1];
        if (!last) return null;
        return <circle cx={last.x} cy={last.y} r="3" fill={color} stroke="#fff" strokeWidth="1.5" />;
      })()}
    </svg>
  );
}

function StatCardConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt: StatCardOption = {
    ...DEFAULT_CARD_OPT,
    ...(widget.option as StatCardOption),
  };

  const patch = (p: Partial<StatCardOption>) => {
    onChange({ ...opt, ...p });
  };

  const iconOptions = [
    { label: t('statCard.icon.chart'), value: 'chart' },
    { label: t('statCard.icon.dashboard'), value: 'dashboard' },
    { label: t('statCard.icon.user'), value: 'user' },
    { label: t('statCard.icon.database'), value: 'database' },
    { label: t('statCard.icon.cloud'), value: 'cloud' },
    { label: t('statCard.icon.shield'), value: 'shield' },
    { label: t('statCard.icon.time'), value: 'time' },
    { label: t('statCard.icon.none'), value: '' },
  ];

  const trendOptions = [
    { label: t('statCard.trend.area'), value: 'area' },
    { label: t('statCard.trend.line'), value: 'line' },
    { label: t('statCard.trend.bar'), value: 'bar' },
  ];

  return (
    <div className="flex flex-col gap-2.5 text-xs text-ink-2">
      <Field label={t('statCard.config.icon')}>
        <Select options={iconOptions} value={opt.icon || ''} onChange={(v) => patch({ icon: v })} />
      </Field>

      {opt.icon ? (
        <Field label={t('statCard.config.iconColor')}>
          <ColorInput value={opt.iconColor} defaultValue="#4dd0e1" onChange={(v) => patch({ iconColor: v })} className="w-full" />
        </Field>
      ) : null}

      <Field label={t('statCard.config.unit')}>
        <Input value={opt.unit || ''} onChange={(e) => patch({ unit: e.target.value })} placeholder={t('statCard.config.unitPlaceholder')} />
      </Field>

      <Field label={t('statCard.config.prefix')}>
        <Input value={opt.prefix || ''} onChange={(e) => patch({ prefix: e.target.value })} placeholder={t('statCard.config.prefixPlaceholder')} />
      </Field>

      <Field label={t('statCard.config.decimals')}>
        <Input
          type="number"
          min={0}
          max={4}
          value={opt.decimals ?? 0}
          onChange={(e) => patch({ decimals: Number(e.target.value) || 0 })}
        />
      </Field>

      <Field label={t('statCard.config.compareLabel')}>
        <Input value={opt.compareLabel || ''} onChange={(e) => patch({ compareLabel: e.target.value })} placeholder={t('statCard.config.compareLabelPlaceholder')} />
      </Field>

      <label className="flex items-center justify-between py-1 gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('statCard.config.reverseColor')}</span>
        <Switch checked={Boolean(opt.reverseCompareColor)} onChange={(checked) => patch({ reverseCompareColor: checked })} />
      </label>

      <div className="border-t border-line/60 pt-2 space-y-2">
        <span className="font-semibold text-ink block">{t('statCard.config.sparkline')}</span>
        <Field label={t('statCard.config.trendType')}>
          <Select
            options={trendOptions}
            value={opt.trendType || 'area'}
            onChange={(v) => patch({ trendType: v as StatCardOption['trendType'] })}
          />
        </Field>
        <Field label={t('statCard.config.trendColor')}>
          <ColorInput value={opt.trendColor} defaultValue="#4dd0e1" onChange={(v) => patch({ trendColor: v })} className="w-full" />
        </Field>
      </div>
    </div>
  );
}
