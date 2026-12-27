/**
 * 大屏时间范围选择器组件（DOC-03 §7.1 / 控制与逻辑）。
 * 提供大屏深色科技风快捷时间筛选按钮组（今日、近7天、近30天、本月、本年等），
 * 切换时触发 'change' 事件并携带 { value, label } 载荷，联动关联组件或数据集。
 * M20：styleType 三种样式落地、选项可增删改、主题取色合规。
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from 'chestnut';
import { dispatchWidgetEvent } from '@/hooks/useWidgetEvents';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { ColorInput, Select, withAlpha } from 'chestnut';

export interface TimeSelectOption {
  styleType: 'capsule' | 'flat' | 'outline';
  defaultValue: string;
  options: Array<{ label: string; value: string }>;
  color: string;
  activeBg: string;
  fontSize: number;
}

const DEFAULT_TIME_SELECT_OPT: TimeSelectOption = {
  styleType: 'capsule',
  defaultValue: '7d',
  options: [
    { label: '今日', value: 'today' },
    { label: '昨日', value: 'yesterday' },
    { label: '近7天', value: '7d' },
    { label: '近30天', value: '30d' },
    { label: '本月', value: 'month' },
    { label: '今年', value: 'year' },
  ],
  color: '#4dd0e1',
  activeBg: 'rgba(77, 208, 225, 0.2)',
  fontSize: 13,
};

export const timeSelectDef: WidgetDef = {
  type: 'time-select',
  label: '时间选择',
  icon: 'calendar',
  group: 'logic',
  supportedEvents: ['change'],
  size: { w: 420, h: 48 },
  slots: [],
  defaults: () => ({
    option: {
      ...DEFAULT_TIME_SELECT_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: TimeSelectRender,
  Config: TimeSelectConfig,
};

function TimeSelectRender({ widget, theme }: WidgetRenderProps) {
  const opt: TimeSelectOption = {
    ...DEFAULT_TIME_SELECT_OPT,
    ...(widget.option as Partial<TimeSelectOption>),
  };

  const [activeVal, setActiveVal] = useState<string>(opt.defaultValue || opt.options[0]?.value || '');
  const color = opt.color || '#4dd0e1';
  const light = theme === 'light';

  const handleSelect = (item: { label: string; value: string }) => {
    setActiveVal(item.value);
    // 携带选中值载荷：管线条件脚本/动作可经 packet.payload.value / .label 消费
    dispatchWidgetEvent(widget, 'change', { value: item.value, label: item.label });
  };

  const styleType = opt.styleType || 'capsule';
  const containerCls =
    styleType === 'flat'
      ? 'flex w-full items-center gap-1 overflow-x-auto'
      : styleType === 'outline'
        ? `flex w-full items-center gap-1 overflow-x-auto rounded-sm border p-1 ${
            light ? '' : 'bg-[color:var(--screen-panel,rgb(17_30_52_/_0.72))]'
          }`
        : `flex w-full items-center gap-1 overflow-x-auto rounded-full border p-1.5 ${
            light ? '' : 'bg-[color:var(--screen-panel,rgb(17_30_52_/_0.72))]'
          }`;

  return (
    <div className="flex size-full items-center justify-center p-1">
      <div className={containerCls} style={{ fontSize: opt.fontSize || 13 }}>
        {opt.options.map((item) => {
          const isActive = activeVal === item.value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => handleSelect(item)}
              className={`flex-1 whitespace-nowrap px-2.5 py-1 font-medium transition-all ${
                styleType === 'capsule' ? 'rounded-full' : 'rounded-md'
              } ${light ? '' : 'hover:text-[color:rgb(var(--screen-text,230_237_247))]'}`}
              style={{
                color: isActive ? color : light ? '#5c6b7d' : undefined,
                backgroundColor: isActive ? opt.activeBg || 'rgba(77, 208, 225, 0.2)' : 'transparent',
                border: isActive ? `1px solid ${withAlpha(color, '80')}` : '1px solid transparent',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TimeSelectConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt: TimeSelectOption = {
    ...DEFAULT_TIME_SELECT_OPT,
    ...(widget.option as Partial<TimeSelectOption>),
  };

  const patch = (p: Partial<TimeSelectOption>) => onChange(p);

  const updateOption = (idx: number, key: 'label' | 'value', val: string) => {
    const next = opt.options.map((o, i) => (i === idx ? { ...o, [key]: val } : o));
    patch({ options: next });
  };

  return (
    <div className="flex flex-col gap-3 text-xs text-ink-2">
      <label className="flex flex-col gap-1">
        <span>{t('timeSelect.config.style')}</span>
        <Select
          size="sm"
          className="w-full"
          value={opt.styleType}
          onChange={(val) => patch({ styleType: val as TimeSelectOption['styleType'] })}
          options={[
            { value: 'capsule', label: t('timeSelect.style.capsule') },
            { value: 'flat', label: t('timeSelect.style.flat') },
            { value: 'outline', label: t('timeSelect.style.outline') },
          ]}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span>{t('timeSelect.config.defaultValue')}</span>
        <Select
          size="sm"
          className="w-full"
          value={opt.defaultValue}
          onChange={(val) => patch({ defaultValue: String(val) })}
          options={opt.options.map((o) => ({
            value: o.value,
            label: `${o.label} (${o.value})`,
          }))}
        />
      </label>

      {/* 快捷选项增删改 */}
      <div className="flex flex-col gap-1.5 rounded border border-line bg-canvas p-2">
        <div className="flex items-center justify-between font-semibold text-ink">
          <span>{t('timeSelect.config.options', { count: opt.options.length })}</span>
          <button
            type="button"
            onClick={() =>
              patch({
                options: [...opt.options, { label: `选项${opt.options.length + 1}`, value: `opt-${Date.now().toString(36)}` }],
              })
            }
            className="flex items-center gap-1 rounded bg-brand/10 px-2 py-1 text-brand transition-colors hover:bg-brand/20"
          >
            <Icon name="plus" size={12} />
            <span>{t('timeSelect.config.add')}</span>
          </button>
        </div>
        <p className="text-[11px] text-ink-3">{t('timeSelect.config.valueHint')}</p>
        <div className="flex flex-col gap-1.5">
          {opt.options.map((o, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <input
                className="h-7 min-w-0 flex-1 rounded border border-line bg-canvas px-2 text-xs text-ink"
                value={o.label}
                placeholder={t('timeSelect.config.labelPlaceholder')}
                onChange={(e) => updateOption(idx, 'label', e.target.value)}
              />
              <input
                className="h-7 min-w-0 flex-1 rounded border border-line bg-canvas px-2 font-mono text-xs text-ink"
                value={o.value}
                placeholder="value"
                onChange={(e) => updateOption(idx, 'value', e.target.value)}
              />
              <button
                type="button"
                onClick={() => patch({ options: opt.options.filter((_, i) => i !== idx) })}
                className="shrink-0 text-[11px] text-danger hover:underline"
              >
                {t('actions.delete', { ns: 'common' })}
              </button>
            </div>
          ))}
        </div>
      </div>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('timeSelect.config.color')}</span>
        <ColorInput
                  value={opt.color}
                  onChange={(v) => patch({ color: v })}
                  className="w-40"
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('timeSelect.config.fontSize')}</span>
        <input
          type="number"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          value={opt.fontSize}
          min={10}
          max={24}
          onChange={(e) => patch({ fontSize: Number(e.target.value) || 13 })}
        />
      </label>

      <label className="flex items-center justify-between gap-2">
        <span className="shrink-0 whitespace-nowrap">{t('timeSelect.config.activeBg')}</span>
        <input
          type="text"
          className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
          value={opt.activeBg}
          onChange={(e) => patch({ activeBg: e.target.value })}
          placeholder="rgba(77, 208, 225, 0.2)"
        />
      </label>
    </div>
  );
}
