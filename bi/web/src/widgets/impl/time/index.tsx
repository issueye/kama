/**
 * time 时间组件（DOC-01 §4.7 / DOC-03 §7.1）
 * 本地时钟，秒级自刷新；支持完整时钟、部件拆分、水平/堆叠/胶囊布局、前置图标与单行独占配置。
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from 'chestnut';
import { Switch } from 'chestnut';
import { NumberInput } from 'chestnut';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { ColorInput } from 'chestnut';
import { Select } from 'chestnut';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

export type TimePart = 'clock' | 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second' | 'weekday';
export type TimeLayout = 'inline' | 'stacked' | 'badge';

export interface TimeWidgetOption {
  part?: TimePart;
  layout?: TimeLayout;
  showDate?: boolean;
  showWeekday?: boolean;
  showSeconds?: boolean;
  showIcon?: boolean;
  timeFontSize?: number;
  timeColor?: string;
  style?: {
    fontFamily?: string;
    fontSize?: number;
    textColor?: string;
    fontWeight?: 'normal' | '500' | 'bold';
  };
}

export const TIME_PARTS: Array<{ key: TimePart; label: string }> = [
  { key: 'clock', label: '时钟（完整模式）' },
  { key: 'year', label: '年 (YYYY)' },
  { key: 'month', label: '月 (MM)' },
  { key: 'day', label: '日 (DD)' },
  { key: 'hour', label: '时 (HH)' },
  { key: 'minute', label: '分 (mm)' },
  { key: 'second', label: '秒 (ss)' },
  { key: 'weekday', label: '星期 (Weekday)' },
];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function timePartText(now: Date, part: TimePart): string {
  switch (part) {
    case 'year':
      return String(now.getFullYear());
    case 'month':
      return pad(now.getMonth() + 1);
    case 'day':
      return pad(now.getDate());
    case 'hour':
      return pad(now.getHours());
    case 'minute':
      return pad(now.getMinutes());
    case 'second':
      return pad(now.getSeconds());
    case 'weekday':
      return `星期${WEEK[now.getDay()]}`;
    default:
      return '';
  }
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function TimeBody({
  theme,
  option,
  boxH,
}: {
  theme: 'dark' | 'light';
  option: TimeWidgetOption;
  boxH: number;
}) {
  const now = useNow();
  const part = TIME_PARTS.some((p) => p.key === option.part) ? (option.part as TimePart) : 'clock';
  const layout = option.layout || 'stacked';
  const showDate = option.showDate !== false;
  const showWeekday = option.showWeekday !== false;
  const showSeconds = option.showSeconds !== false;
  const showIcon = Boolean(option.showIcon);

  const s = option.style ?? {};
  const mainColor = option.timeColor || s.textColor || (theme === 'light' ? '#243342' : '#ffffff');
  const subColor = theme === 'light' ? '#64748b' : '#94a3b8';

  const defaultFontSize = Math.round(Math.min(Math.max(boxH * (showDate ? 0.36 : 0.5), 20), 72));
  const timeFontSize = option.timeFontSize || s.fontSize || defaultFontSize;

  if (part !== 'clock') {
    return (
      <div
        className="flex h-full w-full items-center justify-center font-mono font-bold leading-none select-none"
        style={{
          color: mainColor,
          fontSize: `${timeFontSize}px`,
          whiteSpace: 'nowrap',
        }}
      >
        {timePartText(now, part)}
      </div>
    );
  }

  const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}${showSeconds ? `:${pad(now.getSeconds())}` : ''}`;
  const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const weekStr = `星期${WEEK[now.getDay()]}`;

  if (layout === 'inline') {
    return (
      <div className="flex h-full w-full items-center justify-center gap-3 px-3 font-mono select-none">
        {showIcon ? (
          <div className="flex size-7 shrink-0 items-center justify-center rounded bg-brand/10 text-brand">
            <Icon name="clock" size={16} />
          </div>
        ) : null}
        {showDate ? <span className="text-xs shrink-0" style={{ color: subColor }}>{dateStr}</span> : null}
        {showWeekday ? <span className="text-xs shrink-0" style={{ color: subColor }}>{weekStr}</span> : null}
        <span
          className="font-bold tracking-tight shrink-0"
          style={{ color: mainColor, fontSize: `${timeFontSize}px` }}
        >
          {timeStr}
        </span>
      </div>
    );
  }

  if (layout === 'badge') {
    return (
      <div className="flex h-full w-full items-center justify-center px-3 select-none">
        <div className="inline-flex items-center gap-2 rounded-full border border-brand/30 bg-brand/10 px-3 py-1 font-mono">
          <Icon name="clock" size={13} className="text-brand animate-spin" />
          {showDate ? <span className="text-[11px] text-ink-2">{dateStr}</span> : null}
          <span className="font-bold text-xs text-brand">{timeStr}</span>
        </div>
      </div>
    );
  }

  // 默认 stacked 垂直排版
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 font-mono select-none">
      <div className="flex items-center gap-2" style={{ color: mainColor }}>
        {showIcon ? <Icon name="clock" size={18} /> : null}
        <span
          className="font-bold leading-none tracking-tight"
          style={{ color: mainColor, fontSize: `${timeFontSize}px` }}
        >
          {timeStr}
        </span>
      </div>
      {showDate || showWeekday ? (
        <div className="flex items-center gap-2 text-xs font-normal" style={{ color: subColor }}>
          {showDate ? <span>{dateStr}</span> : null}
          {showWeekday ? <span>{weekStr}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export const timeDef: WidgetDef = {
  type: 'time',
  label: '时间',
  icon: 'clock',
  group: 'text',
  size: { w: 260, h: 90 },
  slots: [],
  defaults: () => ({
    option: {
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
      part: 'clock',
      layout: 'stacked',
      showDate: true,
      showWeekday: true,
      showSeconds: true,
      showIcon: false,
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: ({ widget, theme }: WidgetRenderProps) => {
    return <TimeBody theme={theme} option={(widget.option ?? {}) as TimeWidgetOption} boxH={widget.h || 90} />;
  },
  Config: ({ widget, onChange }: WidgetConfigProps) => {
    const { t } = useTranslation('widgets');
    const option = (widget.option ?? {}) as TimeWidgetOption;
    const part = TIME_PARTS.some((p) => p.key === option.part) ? (option.part as TimePart) : 'clock';
    const patch = (p: Partial<TimeWidgetOption>) => onChange(p);

    return (
      <div className="flex flex-col gap-2.5 text-xs text-ink-2">
        <label className="flex items-center justify-between gap-2">
          <span className="shrink-0 whitespace-nowrap">{t('time.config.part')}</span>
          <Select
            size="sm"
            className="w-40 shrink-0"
            value={part}
            onChange={(val) => patch({ part: val as TimePart })}
            options={TIME_PARTS.map((p) => ({
              value: p.key,
              label: t(`time.part.${p.key}`),
            }))}
          />
        </label>

        {part === 'clock' ? (
          <>
            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('time.config.layout')}</span>
              <Select
                size="sm"
                className="w-40 shrink-0"
                value={option.layout || 'stacked'}
                onChange={(val) => patch({ layout: val as TimeLayout })}
                options={[
                  { value: 'stacked', label: t('time.layout.stacked') },
                  { value: 'inline', label: t('time.layout.inline') },
                  { value: 'badge', label: t('time.layout.badge') },
                ]}
              />
            </label>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="shrink-0 whitespace-nowrap">{t('time.config.showDate')}</span>
              <Switch size="sm" checked={option.showDate !== false} onChange={(checked) => patch({ showDate: checked })} />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('time.config.showWeekday')}</span>
              <Switch size="sm" checked={option.showWeekday !== false} onChange={(checked) => patch({ showWeekday: checked })} />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('time.config.showSeconds')}</span>
              <Switch size="sm" checked={option.showSeconds !== false} onChange={(checked) => patch({ showSeconds: checked })} />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('time.config.showIcon')}</span>
              <Switch size="sm" checked={Boolean(option.showIcon)} onChange={(checked) => patch({ showIcon: checked })} />
            </div>

            <label className="flex items-center justify-between gap-2 pt-1">
              <span className="shrink-0 whitespace-nowrap">{t('time.config.fontSize')}</span>
              <div className="w-40 shrink-0">
                <NumberInput
                  size="sm"
                  min={12}
                  max={72}
                  value={option.timeFontSize}
                  onChange={(v) => patch({ timeFontSize: v ?? undefined })}
                />
              </div>
            </label>

            <label className="flex items-center justify-between gap-2">
              <span className="shrink-0 whitespace-nowrap">{t('time.config.timeColor')}</span>
              <ColorInput
                              value={option.timeColor}
                              defaultValue="#ffffff"
                              onChange={(v) => patch({ timeColor: v })}
                              className="w-40"
              />
            </label>
          </>
        ) : (
          <p className="text-xs text-ink-3">{t('time.config.partHint')}</p>
        )}
      </div>
    );
  },
};
