/**
 * 非可视组件：Timer 定时器（DOC-03 §7.1 / Delphi RAD 思想）。
 * 设计态：展示 Delphi 经典 48x48 定时器小图标卡片，可自由拖放与选中配置；
 * 运行态：不占位，后台定时触发个组件定的多个目标组件刷新，并派发 'timer' 事件动作。
 */
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from 'chestnut';
import { Checkbox, NumberInput, Switch } from 'chestnut';
import { dispatchWidgetEvent, useRuntimeStore } from '@/hooks/useWidgetEvents';
import { useEditorStore } from '@/store/editor';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';

interface TimerOption {
  interval: number; // 毫秒
  enabled: boolean;
  repeat: boolean;
  targetWidgetIds?: string[]; // 绑定的目标刷新组件 ID 列表
}

function TimerRender({ widget }: WidgetRenderProps) {
  const rawTimer = widget.option?.timer as Partial<TimerOption> | undefined;
  const timerOpt: TimerOption = {
    interval: Number(rawTimer?.interval) || 5000,
    enabled: rawTimer?.enabled !== false,
    repeat: rawTimer?.repeat !== false,
    targetWidgetIds: rawTimer?.targetWidgetIds ?? [],
  };

  // 运行态后台驱动定时器
  useEffect(() => {
    if (!timerOpt.enabled || timerOpt.interval <= 0) return;

    const trigger = () => {
      // 1. 刷新所有绑定的目标组件
      if (timerOpt.targetWidgetIds && timerOpt.targetWidgetIds.length > 0) {
        for (const targetId of timerOpt.targetWidgetIds) {
          useRuntimeStore.getState().refreshWidget(targetId);
        }
      }
      // 2. 派发通用 timer 事件
      dispatchWidgetEvent(widget, 'timer');
    };

    if (!timerOpt.repeat) {
      const timeoutId = window.setTimeout(trigger, timerOpt.interval);
      return () => clearTimeout(timeoutId);
    }

    // 与 table 轮询行为一致：页面转入后台时挂起触发，避免无谓刷新与事件风暴
    const intervalId = window.setInterval(() => {
      if (document.hidden) return;
      trigger();
    }, timerOpt.interval);
    return () => clearInterval(intervalId);
  }, [widget, timerOpt.enabled, timerOpt.interval, timerOpt.repeat, JSON.stringify(timerOpt.targetWidgetIds)]);

  // 设计态展示 Delphi 风格小徽章
  const targetCount = timerOpt.targetWidgetIds?.length ?? 0;

  return (
    <div className="flex size-full items-center justify-center p-1">
      <div
        className="flex size-full flex-col items-center justify-center rounded-sm border p-2"
        style={{ background: 'var(--screen-panel, rgb(17 30 52 / .72))', borderColor: 'rgb(var(--screen-palette-1, 77 208 225) / .4)' }}
      >
        <div className="flex size-8 items-center justify-center rounded-sm" style={{ background: 'rgb(var(--screen-palette-1, 77 208 225) / .15)', color: 'rgb(var(--screen-palette-1, 77 208 225))' }}>
          <Icon name="clock" size={18} />
        </div>
        <span className="mt-1 truncate text-11 font-medium" style={{ color: 'rgb(var(--screen-text, 230 237 247))' }}>
          {widget.name || '定时器'}
        </span>
        <span className="text-10 font-mono" style={{ color: 'rgb(var(--screen-palette-1, 77 208 225) / .8)' }}>
          {timerOpt.enabled ? `${timerOpt.interval}ms · ${targetCount}绑` : '已暂停'}
        </span>
      </div>
    </div>
  );
}

function TimerConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const rawTimer = widget.option?.timer as Partial<TimerOption> | undefined;
  const timerOpt: TimerOption = {
    interval: Number(rawTimer?.interval) || 5000,
    enabled: rawTimer?.enabled !== false,
    repeat: rawTimer?.repeat !== false,
    targetWidgetIds: rawTimer?.targetWidgetIds ?? [],
  };

  const widgets = useEditorStore((s) => s.widgets);
  const otherWidgets = widgets.filter((w) => w.id !== widget.id);

  const patchTimer = (patch: Partial<TimerOption>) => {
    onChange({
      timer: { ...timerOpt, ...patch },
    });
  };

  const toggleTarget = (id: string, checked: boolean) => {
    const set = new Set(timerOpt.targetWidgetIds ?? []);
    if (checked) set.add(id);
    else set.delete(id);
    patchTimer({ targetWidgetIds: Array.from(set) });
  };

  return (
    <div className="flex flex-col gap-3 text-xs text-ink-2">
      <label className="flex items-center justify-between">
        <span>{t('timer.config.enabled')}</span>
        <Switch
          size="sm"
          checked={timerOpt.enabled}
          onChange={(checked) => patchTimer({ enabled: checked })}
        />
      </label>

      <label className="flex items-center justify-between">
        <span>{t('timer.config.repeat')}</span>
        <Switch
          size="sm"
          checked={timerOpt.repeat}
          onChange={(checked) => patchTimer({ repeat: checked })}
        />
      </label>

      <label className="flex items-center gap-2">
        <span className="shrink-0">{t('timer.config.interval')}</span>
        <NumberInput
          size="sm"
          min={500}
          max={3600000}
          step={500}
          value={timerOpt.interval}
          onChange={(val) => patchTimer({ interval: val ?? 5000 })}
        />
      </label>

      {/* 绑定目标刷新组件 */}
      <div className="flex flex-col gap-2 rounded border border-line bg-canvas p-2.5">
        <div className="flex items-center justify-between font-semibold text-ink">
          <span>{t('timer.config.targets', { count: timerOpt.targetWidgetIds?.length ?? 0 })}</span>
        </div>
        <p className="text-[11px] text-ink-3">{t('timer.config.targetsHint')}</p>
        <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
          {otherWidgets.length === 0 ? (
            <span className="text-[11px] text-ink-3">{t('timer.config.noTargets')}</span>
          ) : (
            otherWidgets.map((w) => {
              const isChecked = timerOpt.targetWidgetIds?.includes(w.id) ?? false;
              return (
                <label
                  key={w.id}
                  className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 hover:bg-surface"
                >
                  <span className="truncate text-xs font-medium text-ink">
                    {w.name || w.type} <span className="text-[10px] text-ink-3">({w.type})</span>
                  </span>
                  <Checkbox
                    checked={isChecked}
                    onChange={(checked) => toggleTarget(w.id, checked)}
                  />
                </label>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export const timerDef: WidgetDef = {
  type: 'timer',
  label: '定时器',
  icon: 'clock',
  group: 'logic',
  isVisual: false,
  supportedEvents: ['timer'],
  size: { w: 48, h: 48 },
  slots: [],
  defaults: () => ({
    option: {
      timer: {
        interval: 5000,
        enabled: true,
        repeat: true,
        targetWidgetIds: [],
      },
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: TimerRender,
  Config: TimerConfig,
};
