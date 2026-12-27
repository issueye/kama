/**
 * 非可视组件：Event Pipeline 事件管线 / 事件总线（DOC-03 §7.1 / Delphi RAD 架构）。
 * 设计态：展示 Delphi 经典 48x48 科技风管线小图标卡片，可自由拖放与选中配置；
 * 运行态：无 DOM 占位，在后台拦截并汇聚画布所有组件触发的事件，根据多维规则矩阵进行路由与动作流水线调度；
 * 配置态：提供管线规则流管理器与内置「实时事件流监视器（Event Monitor）」。
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from 'chestnut';
import { Checkbox, Field, Input, Select, Switch } from 'chestnut';
import { useRuntimeStore } from '@/hooks/useWidgetEvents';
import { useEditorStore } from '@/store/editor';
import type {
  EventPipelineOption,
  PipelineRule,
  WidgetAction,
  WidgetActionType,
  WidgetEventType,
} from '@/types/widget';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { getWidgetDef } from '../../registry';

const ALL_EVENT_TYPES: Array<{ type: WidgetEventType; label: string }> = [
  { type: 'click', label: 'OnClick (单击)' },
  { type: 'dblclick', label: 'OnDblClick (双击)' },
  { type: 'mouseenter', label: 'OnMouseEnter (移入)' },
  { type: 'mouseleave', label: 'OnMouseLeave (移出)' },
  { type: 'change', label: 'OnChange (改变)' },
  { type: 'timer', label: 'OnTimer (定时)' },
  { type: 'dataLoaded', label: 'OnDataLoaded (数据就绪)' },
];

const ACTION_META: Record<WidgetActionType, { label: string; needTarget: boolean }> = {
  toggle: { label: '切换组件显隐 (Toggle)', needTarget: true },
  show: { label: '显示目标组件 (Show)', needTarget: true },
  hide: { label: '隐藏目标组件 (Hide)', needTarget: true },
  refresh: { label: '重新拉取数据 (Refresh)', needTarget: true },
  openUrl: { label: '打开外部链接 (Open URL)', needTarget: false },
  toast: { label: '弹出提示消息 (Toast)', needTarget: false },
  httpRequest: { label: '发送网络请求 (HTTP Request)', needTarget: false },
  customScript: { label: '执行自定义脚本 (JavaScript)', needTarget: false },
};

export const eventPipelineDef: WidgetDef = {
  type: 'event-pipeline',
  label: '事件管线',
  icon: 'filter',
  group: 'logic',
  isVisual: false,
  size: { w: 48, h: 48 },
  slots: [],
  defaults: () => ({
    option: {
      pipeline: {
        enabled: true,
        rules: [],
      },
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: EventPipelineRender,
  Config: EventPipelineConfig,
};

function EventPipelineRender({ widget }: WidgetRenderProps) {
  const raw = widget.option?.pipeline as Partial<EventPipelineOption> | undefined;
  const pipelineOpt: EventPipelineOption = {
    enabled: raw?.enabled !== false,
    rules: raw?.rules ?? [],
  };

  const eventCount = useRuntimeStore((s) => s.eventStream.length);
  const activeRuleCount = pipelineOpt.rules.filter((r) => r.enabled !== false).length;

  return (
    <div className="flex size-full items-center justify-center p-1">
      <div
        className="flex size-full flex-col items-center justify-center rounded-sm border p-2"
        style={{ background: 'var(--screen-panel, rgb(17 30 52 / .72))', borderColor: 'rgb(var(--screen-palette-4, 138 180 248) / .4)' }}
      >
        <div className="flex size-8 items-center justify-center rounded-md bg-purple-500/15 text-purple-400">
          <Icon name="filter" size={18} />
        </div>
        <span className="mt-1 truncate text-11 font-medium" style={{ color: 'rgb(var(--screen-text, 230 237 247))' }}>
          {widget.name || '事件管线'}
        </span>
        <span className="text-[9px] font-mono text-purple-400/80">
          {pipelineOpt.enabled ? `${activeRuleCount}条规则 · ${eventCount}事件` : '已暂停'}
        </span>
      </div>
    </div>
  );
}

function EventPipelineConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const raw = widget.option?.pipeline as Partial<EventPipelineOption> | undefined;
  const pipelineOpt: EventPipelineOption = {
    enabled: raw?.enabled !== false,
    rules: raw?.rules ?? [],
  };

  const [tab, setTab] = useState<'rules' | 'monitor'>('rules');
  const [activeRuleId, setActiveRuleId] = useState<string | null>(pipelineOpt.rules[0]?.id ?? null);

  const widgets = useEditorStore((s) => s.widgets);
  const otherWidgets = widgets.filter((w) => w.id !== widget.id);

  const eventStream = useRuntimeStore((s) => s.eventStream);
  const clearEventStream = useRuntimeStore((s) => s.clearEventStream);

  const patchPipeline = (patch: Partial<EventPipelineOption>) => {
    onChange({
      pipeline: { ...pipelineOpt, ...patch },
    });
  };

  const addRule = () => {
    const newRule: PipelineRule = {
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `管线规则 #${pipelineOpt.rules.length + 1}`,
      enabled: true,
      sourceWidgetIds: ['*'],
      eventTypes: ['*'],
      actions: [],
    };
    const nextRules = [...pipelineOpt.rules, newRule];
    patchPipeline({ rules: nextRules });
    setActiveRuleId(newRule.id);
  };

  const deleteRule = (ruleId: string) => {
    const nextRules = pipelineOpt.rules.filter((r) => r.id !== ruleId);
    patchPipeline({ rules: nextRules });
    if (activeRuleId === ruleId) {
      setActiveRuleId(nextRules[0]?.id ?? null);
    }
  };

  const updateRule = (ruleId: string, patch: Partial<PipelineRule>) => {
    const nextRules = pipelineOpt.rules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r));
    patchPipeline({ rules: nextRules });
  };

  const activeRule = pipelineOpt.rules.find((r) => r.id === activeRuleId);

  const inputCls = 'h-7 w-full rounded border border-line bg-canvas px-2 text-xs text-ink placeholder:text-ink-3';

  return (
    <div className="flex flex-col gap-3 text-xs text-ink-2">
      {/* 顶部启用开关与子 Tab */}
      <div className="flex items-center justify-between border-b border-line pb-2">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`rounded px-2 py-1 font-medium transition-colors ${
              tab === 'rules' ? 'bg-purple-500/15 text-purple-400' : 'text-ink-3 hover:text-ink'
            }`}
          >
            {t('eventPipeline.tab.rules', { count: pipelineOpt.rules.length })}
          </button>
          <button
            type="button"
            onClick={() => setTab('monitor')}
            className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
              tab === 'monitor' ? 'bg-purple-500/15 text-purple-400' : 'text-ink-3 hover:text-ink'
            }`}
          >
            <span>{t('eventPipeline.tab.monitor')}</span>
            <span className="rounded-full bg-purple-500/20 px-1 text-[10px]">{eventStream.length}</span>
          </button>
        </div>
        <Switch
          size="sm"
          checked={pipelineOpt.enabled}
          onChange={(checked) => patchPipeline({ enabled: checked })}
        />
      </div>

      {tab === 'rules' ? (
        <div className="flex flex-col gap-3">
          {/* 规则列表 */}
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">{t('eventPipeline.rules.title')}</span>
            <button
              type="button"
              onClick={addRule}
              className="flex items-center gap-1 rounded bg-purple-500/10 px-2 py-1 text-purple-400 transition-colors hover:bg-purple-500/20"
            >
              <Icon name="plus" size={12} />
              <span>{t('eventPipeline.rules.add')}</span>
            </button>
          </div>

          {pipelineOpt.rules.length === 0 ? (
            <div className="rounded border border-dashed border-line p-4 text-center text-ink-3">
              {t('eventPipeline.rules.empty')}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {pipelineOpt.rules.map((rule) => {
                const isActive = rule.id === activeRuleId;
                return (
                  <div
                    key={rule.id}
                    onClick={() => setActiveRuleId(rule.id)}
                    className={`flex cursor-pointer items-center justify-between rounded border p-2 transition-colors ${
                      isActive
                        ? 'border-purple-500/60 bg-purple-500/10 text-ink'
                        : 'border-line bg-canvas hover:bg-surface'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span
                        className="size-1.5 rounded-full"
                        style={{
                          background: rule.enabled
                            ? 'rgb(var(--screen-palette-4, 138 180 248))'
                            : 'rgb(var(--screen-text-sub, 143 163 191) / .6)',
                        }}
                      />
                      <span className="truncate font-medium">{rule.name}</span>
                    </div>
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <Switch
                        size="sm"
                        checked={rule.enabled}
                        onChange={(checked) => updateRule(rule.id, { enabled: checked })}
                      />
                      <button
                        type="button"
                        onClick={() => deleteRule(rule.id)}
                        className="text-danger hover:underline text-[11px]"
                      >
                        {t('actions.delete', { ns: 'common' })}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 选中规则的详细配置 */}
          {activeRule && (
            <div className="mt-2 flex flex-col gap-3 rounded-lg border border-line bg-surface/60 p-2.5">
              <div className="font-semibold text-ink">{t('eventPipeline.rule.edit', { name: activeRule.name })}</div>

              <Field label={t('eventPipeline.rule.name')}>
                <Input
                  value={activeRule.name}
                  onChange={(e) => updateRule(activeRule.id, { name: e.target.value })}
                  placeholder={t('eventPipeline.rule.name')}
                />
              </Field>

              <Field label={t('eventPipeline.rule.condition')} hint={t('eventPipeline.rule.conditionHint')}>
                <textarea
                  className="w-full rounded border border-line bg-canvas p-1.5 font-mono text-[11px] text-ink"
                  rows={2}
                  placeholder={`如：packet.sourceWidgetType === 'time-select'`}
                  value={activeRule.conditionScript ?? ''}
                  onChange={(e) => updateRule(activeRule.id, { conditionScript: e.target.value })}
                />
              </Field>

              {/* 1. 来源组件过滤 */}
              <div className="flex flex-col gap-1.5 rounded border border-line bg-canvas p-2">
                <div className="flex items-center justify-between font-semibold text-ink">
                  <span>{t('eventPipeline.rule.source')}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateRule(activeRule.id, {
                        sourceWidgetIds: activeRule.sourceWidgetIds.includes('*') ? [] : ['*'],
                      })
                    }
                    className="text-purple-400 hover:underline"
                  >
                    {activeRule.sourceWidgetIds.includes('*') ? t('eventPipeline.rule.deselectAll') : t('eventPipeline.rule.listenAll')}
                  </button>
                </div>
                {!activeRule.sourceWidgetIds.includes('*') && (
                  <div className="max-h-28 space-y-1 overflow-y-auto pr-1">
                    {otherWidgets.map((w) => {
                      const isChecked = activeRule.sourceWidgetIds.includes(w.id);
                      return (
                        <label key={w.id} className="flex cursor-pointer items-center justify-between py-0.5">
                          <span className="truncate text-[11px]">
                            {w.name || w.type} ({w.type})
                          </span>
                          <Checkbox
                            checked={isChecked}
                            onChange={(checked) => {
                              const set = new Set(activeRule.sourceWidgetIds);
                              if (checked) set.add(w.id);
                              else set.delete(w.id);
                              updateRule(activeRule.id, { sourceWidgetIds: Array.from(set) });
                            }}
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. 事件类型过滤 */}
              <div className="flex flex-col gap-1.5 rounded border border-line bg-canvas p-2">
                <div className="flex items-center justify-between font-semibold text-ink">
                  <span>{t('eventPipeline.rule.eventTypes')}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateRule(activeRule.id, {
                        eventTypes: activeRule.eventTypes.includes('*') ? [] : ['*'],
                      })
                    }
                    className="text-purple-400 hover:underline"
                  >
                    {activeRule.eventTypes.includes('*') ? t('eventPipeline.rule.deselectAll') : t('eventPipeline.rule.allEvents')}
                  </button>
                </div>
                {!activeRule.eventTypes.includes('*') && (
                  <div className="flex flex-col gap-1 pt-1">
                    {ALL_EVENT_TYPES.map((ev) => {
                      const isChecked = activeRule.eventTypes.includes(ev.type);
                      return (
                        <label key={ev.type} className="flex cursor-pointer items-center justify-between text-[11px] py-0.5">
                          <span className="shrink-0 whitespace-nowrap">{t(`eventPipeline.event.${ev.type}`)} ({ev.type})</span>
                          <Checkbox
                            checked={isChecked}
                            onChange={(checked) => {
                              const set = new Set(activeRule.eventTypes);
                              if (checked) set.add(ev.type);
                              else set.delete(ev.type);
                              updateRule(activeRule.id, { eventTypes: Array.from(set) });
                            }}
                          />
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 3. 动作流水线 */}
              <div className="flex flex-col gap-2 rounded border border-line bg-canvas p-2">
                <div className="flex items-center justify-between font-semibold text-ink">
                  <span>{t('eventPipeline.rule.actions', { count: activeRule.actions.length })}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const newAct: WidgetAction = {
                        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        type: 'refresh',
                        targetWidgetId: otherWidgets[0]?.id || '',
                      };
                      updateRule(activeRule.id, { actions: [...activeRule.actions, newAct] });
                    }}
                    className="flex items-center gap-1 text-purple-400 hover:underline"
                  >
                    <Icon name="plus" size={12} />
                    <span>{t('eventPipeline.rule.addAction')}</span>
                  </button>
                </div>

                {activeRule.actions.map((act, actIdx) => {
                  const meta = ACTION_META[act.type] ?? { label: act.type, needTarget: true };
                  return (
                    <div key={act.id} className="flex flex-col gap-1.5 rounded border border-line/80 bg-surface p-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] text-ink-3">{t('eventPipeline.rule.step', { n: actIdx + 1 })}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const nextActs = activeRule.actions.filter((a) => a.id !== act.id);
                            updateRule(activeRule.id, { actions: nextActs });
                          }}
                          className="text-danger hover:underline text-[10px]"
                        >
                          {t('actions.delete', { ns: 'common' })}
                        </button>
                      </div>

                      <Select
                        size="sm"
                        className="w-full"
                        value={act.type}
                        onChange={(val) => {
                          const nextActs = activeRule.actions.map((a) =>
                            a.id === act.id ? { ...a, type: val as WidgetActionType } : a,
                          );
                          updateRule(activeRule.id, { actions: nextActs });
                        }}
                        options={Object.entries(ACTION_META).map(([k]) => ({
                          value: k,
                          label: t(`eventPipeline.action.${k}`),
                        }))}
                      />

                      {meta.needTarget && (
                        <Select
                          size="sm"
                          className="w-full"
                          placeholder={t('eventPipeline.rule.targetPlaceholder')}
                          value={act.targetWidgetId ?? ''}
                          onChange={(val) => {
                            const nextActs = activeRule.actions.map((a) =>
                              a.id === act.id ? { ...a, targetWidgetId: String(val) } : a,
                            );
                            updateRule(activeRule.id, { actions: nextActs });
                          }}
                          options={otherWidgets.map((w) => ({
                            value: w.id,
                            label: `${w.name} (${t(`def.${getWidgetDef(w.type).type}`)})`,
                          }))}
                        />
                      )}

                      {act.type === 'toast' && (
                        <div className="flex flex-col gap-1.5">
                          <input
                            className={inputCls}
                            placeholder={t('eventPipeline.rule.toastPlaceholder')}
                            value={act.message ?? ''}
                            onChange={(e) => {
                              const nextActs = activeRule.actions.map((a) =>
                                a.id === act.id ? { ...a, message: e.target.value } : a,
                              );
                              updateRule(activeRule.id, { actions: nextActs });
                            }}
                          />
                          <Select
                            size="sm"
                            className="w-full"
                            value={act.toastType ?? 'info'}
                            onChange={(val) => {
                              const nextActs = activeRule.actions.map((a) =>
                                a.id === act.id ? { ...a, toastType: val as WidgetAction['toastType'] } : a,
                              );
                              updateRule(activeRule.id, { actions: nextActs });
                            }}
                            options={[
                              { value: 'info', label: t('eventPipeline.toast.info') },
                              { value: 'success', label: t('eventPipeline.toast.success') },
                              { value: 'warning', label: t('eventPipeline.toast.warning') },
                              { value: 'error', label: t('eventPipeline.toast.error') },
                            ]}
                          />
                        </div>
                      )}

                      {act.type === 'openUrl' && (
                        <div className="flex flex-col gap-1.5">
                          <input
                            className={inputCls}
                            placeholder={t('eventPipeline.rule.urlPlaceholder')}
                            value={act.url ?? ''}
                            onChange={(e) => {
                              const nextActs = activeRule.actions.map((a) =>
                                a.id === act.id ? { ...a, url: e.target.value } : a,
                              );
                              updateRule(activeRule.id, { actions: nextActs });
                            }}
                          />
                          <Select
                            size="sm"
                            className="w-full"
                            value={act.targetWindow ?? '_blank'}
                            onChange={(val) => {
                              const nextActs = activeRule.actions.map((a) =>
                                a.id === act.id ? { ...a, targetWindow: val as WidgetAction['targetWindow'] } : a,
                              );
                              updateRule(activeRule.id, { actions: nextActs });
                            }}
                            options={[
                              { value: '_blank', label: t('eventPipeline.rule.windowBlank') },
                              { value: '_self', label: t('eventPipeline.rule.windowSelf') },
                            ]}
                          />
                        </div>
                      )}

                      {act.type === 'httpRequest' && (
                        <div className="flex flex-col gap-1.5">
                          <input
                            className={inputCls}
                            placeholder={t('eventPipeline.rule.httpUrlPlaceholder')}
                            value={act.url ?? ''}
                            onChange={(e) => {
                              const nextActs = activeRule.actions.map((a) =>
                                a.id === act.id ? { ...a, url: e.target.value } : a,
                              );
                              updateRule(activeRule.id, { actions: nextActs });
                            }}
                          />
                          <Select
                            size="sm"
                            className="w-full"
                            value={act.httpMethod ?? 'GET'}
                            onChange={(val) => {
                              const nextActs = activeRule.actions.map((a) =>
                                a.id === act.id ? { ...a, httpMethod: val as WidgetAction['httpMethod'] } : a,
                              );
                              updateRule(activeRule.id, { actions: nextActs });
                            }}
                            options={[
                              { value: 'GET', label: 'GET' },
                              { value: 'POST', label: 'POST' },
                              { value: 'PUT', label: 'PUT' },
                              { value: 'DELETE', label: 'DELETE' },
                            ]}
                          />
                          {act.httpMethod && act.httpMethod !== 'GET' && (
                            <textarea
                              className="w-full rounded border border-line bg-canvas p-1.5 font-mono text-[11px] text-ink"
                              rows={3}
                              placeholder={t('eventPipeline.rule.bodyPlaceholder')}
                              value={act.httpBody ?? ''}
                              onChange={(e) => {
                                const nextActs = activeRule.actions.map((a) =>
                                  a.id === act.id ? { ...a, httpBody: e.target.value } : a,
                                );
                                updateRule(activeRule.id, { actions: nextActs });
                              }}
                            />
                          )}
                          <input
                            className={inputCls}
                            placeholder={t('eventPipeline.rule.successPlaceholder')}
                            value={act.message ?? ''}
                            onChange={(e) => {
                              const nextActs = activeRule.actions.map((a) =>
                                a.id === act.id ? { ...a, message: e.target.value } : a,
                              );
                              updateRule(activeRule.id, { actions: nextActs });
                            }}
                          />
                        </div>
                      )}

                      {act.type === 'customScript' && (
                        <textarea
                          className="w-full rounded border border-line bg-canvas p-1.5 font-mono text-[11px] text-ink"
                          rows={4}
                          placeholder={t('eventPipeline.rule.scriptPlaceholder')}
                          value={act.script ?? ''}
                          onChange={(e) => {
                            const nextActs = activeRule.actions.map((a) =>
                              a.id === act.id ? { ...a, script: e.target.value } : a,
                            );
                            updateRule(activeRule.id, { actions: nextActs });
                          }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* 实时事件流监控面板 (Monitor) */
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">{t('eventPipeline.monitor.title')}</span>
            <button
              type="button"
              onClick={clearEventStream}
              className="text-danger hover:underline text-[11px]"
            >
              {t('eventPipeline.monitor.clear')}
            </button>
          </div>

          {eventStream.length === 0 ? (
            <div className="rounded border border-dashed border-line p-6 text-center text-ink-3">
              {t('eventPipeline.monitor.empty')}
            </div>
          ) : (
            <div className="max-h-96 space-y-1.5 overflow-y-auto font-mono text-[11px] pr-1">
              {eventStream.map((packet) => (
                <div
                  key={packet.id}
                  className="flex flex-col gap-0.5 rounded border border-line bg-canvas p-2 shadow-sm"
                >
                  <div className="flex items-center justify-between text-purple-400">
                    <span className="font-bold">{packet.eventType}</span>
                    <span className="text-[10px] text-ink-3">
                      {new Date(packet.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-ink">
                    {t('eventPipeline.monitor.source')} <span className="font-medium">{packet.sourceWidgetName}</span>{' '}
                    <span className="text-[10px] text-ink-3">({packet.sourceWidgetType})</span>
                  </div>
                  {packet.payload !== undefined && (
                    <div className="mt-1 rounded bg-surface p-1 text-[10px] text-ink-2 overflow-x-auto">
                      {typeof packet.payload === 'object'
                        ? JSON.stringify(packet.payload)
                        : String(packet.payload)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
