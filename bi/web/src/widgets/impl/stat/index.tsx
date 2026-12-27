/**
 * stat 指标卡组件（DOC-01 §4.7 / DOC-03 §7.1）
 * 扩展千分位、前缀、小数位、科技字体、同环比角标、阈值变色等高级配置。
 */
import type { StaticStatValue } from '@/types/widget';
import { useTranslation } from 'react-i18next';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { CountNumber, NumberInput, Switch, ColorInput, Select, withAlpha } from 'chestnut';

export function MappingHint({ message }: { message?: string }) {
  const { t } = useTranslation('widgets');
  return (
    <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-ink-3">
      {message ?? t('stat.mappingHint')}
    </div>
  );
}

const EMPTY: StaticStatValue = { label: '总销售额', value: 20250, unit: '元', compare: 12.5 };

export interface StatWidgetOption {
  prefix?: string;
  unit?: string;
  decimals?: number;
  useGrouping?: boolean;
  groupingSeparator?: ',' | ' ';
  fontStyle?: 'mono' | 'sans' | 'heavy';
  reverseCompareColor?: boolean;
  enableThreshold?: boolean;
  thresholdMax?: number;
  thresholdMaxColor?: string;
  thresholdMin?: number;
  thresholdMinColor?: string;
  style?: {
    fontFamily?: string;
    fontSize?: number;
    textColor?: string;
    fontWeight?: 'normal' | '500' | 'bold';
  };
}

const DEFAULT_STAT_OPT: StatWidgetOption = {
  prefix: '',
  unit: '',
  decimals: 0,
  useGrouping: true,
  groupingSeparator: ',',
  fontStyle: 'mono',
  reverseCompareColor: false,
  enableThreshold: false,
  thresholdMax: 10000,
  thresholdMaxColor: '#10b981',
  thresholdMin: 0,
  thresholdMinColor: '#ef4444',
};

export function normalizeStatOption(raw: unknown): Required<Omit<StatWidgetOption, 'style'>> {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<StatWidgetOption>;
  return {
    prefix: typeof o.prefix === 'string' ? o.prefix : '',
    unit: typeof o.unit === 'string' ? o.unit : '',
    decimals: typeof o.decimals === 'number' ? Math.max(0, Math.min(4, o.decimals)) : 0,
    useGrouping: o.useGrouping !== false,
    groupingSeparator: o.groupingSeparator === ' ' ? ' ' : ',',
    fontStyle: o.fontStyle === 'sans' || o.fontStyle === 'heavy' ? o.fontStyle : 'mono',
    reverseCompareColor: Boolean(o.reverseCompareColor),
    enableThreshold: Boolean(o.enableThreshold),
    thresholdMax: typeof o.thresholdMax === 'number' ? o.thresholdMax : 10000,
    thresholdMaxColor: typeof o.thresholdMaxColor === 'string' && o.thresholdMaxColor ? o.thresholdMaxColor : '#10b981',
    thresholdMin: typeof o.thresholdMin === 'number' ? o.thresholdMin : 0,
    thresholdMinColor: typeof o.thresholdMinColor === 'string' && o.thresholdMinColor ? o.thresholdMinColor : '#ef4444',
  };
}

function StatBody({
  label,
  value,
  unit,
  compare,
  theme,
  boxH,
  option,
}: {
  label: string;
  value: number | string;
  unit?: string;
  compare?: number;
  theme: 'dark' | 'light';
  boxH: number;
  option: StatWidgetOption;
}) {
  const opt = normalizeStatOption(option);
  const s = option.style ?? {};

  // 基础取色
  let mainColor = s.textColor || (theme === 'light' ? '#243342' : '#ffffff');
  const subColor = theme === 'light' ? '#64748b' : '#94a3b8';

  // 阈值变色逻辑
  if (opt.enableThreshold && typeof value === 'number') {
    if (value >= opt.thresholdMax) {
      mainColor = opt.thresholdMaxColor;
    } else if (value <= opt.thresholdMin) {
      mainColor = opt.thresholdMinColor;
    }
  }

  const finalUnit = unit || opt.unit;

  // 同环比样式
  const isUp = (compare ?? 0) >= 0;
  const isPositiveGood = !opt.reverseCompareColor;
  const compareColor = isUp
    ? isPositiveGood
      ? '#10b981'
      : '#ef4444'
    : isPositiveGood
      ? '#ef4444'
      : '#10b981';

  // 字体大小
  const valueFontSize = Math.round(Math.min(Math.max(boxH * 0.42, 20), 72));

  const fontClass =
    opt.fontStyle === 'mono'
      ? 'font-mono'
      : opt.fontStyle === 'heavy'
        ? 'font-black tracking-tight'
        : 'font-sans font-semibold';

  return (
    <div className="flex h-full w-full flex-col justify-center gap-1.5 px-4 select-none">
      <div className="truncate text-xs font-medium" style={{ color: subColor }}>
        {label}
      </div>

      <div className="flex items-baseline gap-1.5 overflow-hidden">
        {opt.prefix ? (
          <span className="text-sm font-medium opacity-80" style={{ color: mainColor }}>
            {opt.prefix}
          </span>
        ) : null}

        {/* 数值滚动：countup.js 组件化封装，文本由库接管（children 留空） */}
        <CountNumber
          value={value}
          decimalPlaces={opt.decimals}
          separator={opt.useGrouping ? opt.groupingSeparator : ''}
          duration={0.8}
          className={`truncate tracking-tight leading-none ${fontClass}`}
          style={{
            color: mainColor,
            fontSize: s.fontSize ? `${s.fontSize}px` : `${valueFontSize}px`,
          }}
        />

        {finalUnit ? (
          <span className="shrink-0 text-xs ml-0.5" style={{ color: subColor }}>
            {finalUnit}
          </span>
        ) : null}

        {compare !== undefined ? (
          <span
            className="ml-auto shrink-0 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
            style={{ color: compareColor, backgroundColor: withAlpha(compareColor, '1a') }}
          >
            <span>{isUp ? '▲' : '▼'}</span>
            <span>{Math.abs(compare).toFixed(1)}%</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

export const statDef: WidgetDef = {
  type: 'stat',
  label: '指标卡',
  icon: 'stat',
  group: 'text',
  size: { w: 280, h: 120 },
  slots: [
    { key: 'valueField', control: 'single', label: '数值列' },
    { key: 'labelField', control: 'single', label: '标签列' },
    { key: 'compareField', control: 'single', label: '同比列' },
  ],
  defaults: () => ({
    option: {
      ...DEFAULT_STAT_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'rgba(15, 23, 42, 0.65)', borderRadius: 6, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: EMPTY },
  }),
  Render: ({ widget, data, theme }: WidgetRenderProps) => {
    const boxH = widget.h || 120;
    const option = (widget.option ?? {}) as StatWidgetOption;

    if (data.kind === 'stat') {
      return (
        <StatBody
          label={data.label}
          value={data.value}
          unit={data.unit}
          compare={data.compare}
          theme={theme}
          boxH={boxH}
          option={option}
        />
      );
    }
    const v = (widget.dataConfig?.value ?? EMPTY) as StaticStatValue;
    return (
      <StatBody
        label={v.label}
        value={v.value}
        unit={v.unit}
        compare={v.compare}
        theme={theme}
        boxH={boxH}
        option={option}
      />
    );
  },
  Config: ({ widget, onChange }: WidgetConfigProps) => {
    const { t } = useTranslation('widgets');
    const opt = normalizeStatOption(widget.option);
    const patch = (p: Partial<StatWidgetOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('stat.config.prefix')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={opt.prefix}
            onChange={(e) => patch({ prefix: e.target.value })}
            placeholder={t('stat.config.prefixPlaceholder')}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('stat.config.unit')}</span>
          <input
            type="text"
            className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
            value={opt.unit}
            onChange={(e) => patch({ unit: e.target.value })}
            placeholder={t('stat.config.unitPlaceholder')}
          />
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('stat.config.decimals')}</span>
          <div className="w-40 shrink-0">
            <NumberInput
              size="sm"
              min={0}
              max={4}
              value={opt.decimals}
              onChange={(v) => patch({ decimals: v ?? 0 })}
            />
          </div>
        </label>

        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('stat.config.fontStyle')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={opt.fontStyle}
            onChange={(val) => patch({ fontStyle: val as any })}
            options={[
              { value: 'mono', label: t('stat.config.fontMono') },
              { value: 'heavy', label: t('stat.config.fontHeavy') },
              { value: 'sans', label: t('stat.config.fontSans') },
            ]}
          />
        </label>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('stat.config.grouping')}</span>
          <Switch size="sm" checked={opt.useGrouping} onChange={(checked) => patch({ useGrouping: checked })} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('stat.config.reverseColor')}</span>
          <Switch
            size="sm"
            checked={opt.reverseCompareColor}
            onChange={(checked) => patch({ reverseCompareColor: checked })}
          />
        </div>

        {/* 阈值条件格式 */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="shrink-0 whitespace-nowrap">{t('stat.config.threshold')}</span>
          <Switch
            size="sm"
            checked={opt.enableThreshold}
            onChange={(checked) => patch({ enableThreshold: checked })}
          />
        </div>

        {opt.enableThreshold ? (
          <>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('stat.config.thresholdMax')}</span>
              <div className="w-40 shrink-0">
                <NumberInput
                  size="sm"
                  value={opt.thresholdMax}
                  onChange={(v) => patch({ thresholdMax: v ?? 10000 })}
                />
              </div>
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('stat.config.thresholdMaxColor')}</span>
              <ColorInput
                              value={opt.thresholdMaxColor}
                              onChange={(v) => patch({ thresholdMaxColor: v })}
                              className="w-40"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('stat.config.thresholdMin')}</span>
              <div className="w-40 shrink-0">
                <NumberInput
                  size="sm"
                  value={opt.thresholdMin}
                  onChange={(v) => patch({ thresholdMin: v ?? 0 })}
                />
              </div>
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('stat.config.thresholdMinColor')}</span>
              <ColorInput
                              value={opt.thresholdMinColor}
                              onChange={(v) => patch({ thresholdMinColor: v })}
                              className="w-40"
              />
            </label>
          </>
        ) : null}
      </div>
    );
  },
};
