/**
 * 配置面板（右侧，DOC-03 §7.1 / Delphi RAD 思想）：
 * - 【属性 (Properties)】：位置尺寸 → 可见性 (Visible) → 数据绑定 → 标题 → 文字与容器样式 → 私有配置
 * - 【事件 (Events)】：Delphi 风格组件事件与动作系统（OnClick / OnTimer -> 显隐 / 刷新 / 跳转 / 提示）
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getDataset, listDatasetOptions } from '@/api/dataset';
import { Icon } from 'chestnut';
import { AssetSelect } from '@/components/biz/AssetSelect';
import { BG_PRESETS } from '@/editor/bgPresets';
import { ColorInput, NumberInput, Select, Switch, ComboInput, parseColor, formatColor } from 'chestnut';
import { useRequest } from '@/hooks/useRequest';
import { useRuntimeStore } from '@/hooks/useWidgetEvents';
import { useEditorStore } from '@/store/editor';
import type { DatasetOption } from '@/types/dataset';
import type { DataConfig, Widget, WidgetAction, WidgetActionType, WidgetEventBinding, WidgetEventType, WidgetAnimationConfig, WidgetAnimationEase, WidgetAnimationType, WidgetMapping, WidgetOption } from '@/types/widget';
import { ANIMATION_EASE_OPTIONS, ANIMATION_TYPE_OPTIONS, isDistanceAnimation, normalizeAnimation } from '@/widgets/animation';
import { extractValuePaths } from '@/widgets/adapters/template';
import { getWidgetDef } from '@/widgets/registry';

const inputCls = 'h-8 w-full rounded border border-line bg-canvas px-2 text-ink';

const fontFamilyOptions = (t: ReturnType<typeof useTranslation>['t']) => [
  { label: t('editor.font.default'), value: '' },
  { label: t('editor.font.microsoftYahei'), value: 'Microsoft YaHei, sans-serif' },
  { label: t('editor.font.pingfang'), value: 'PingFang SC, sans-serif' },
  { label: t('editor.font.arial'), value: 'Arial, sans-serif' },
  { label: t('editor.font.mono'), value: 'Consolas, Monaco, monospace' },
  { label: t('editor.font.din'), value: 'DIN Alternate, sans-serif' },
];

const fontWeightOptions = (t: ReturnType<typeof useTranslation>['t']) => [
  { label: t('editor.fontWeight.regular'), value: 'normal' },
  { label: t('editor.fontWeight.medium'), value: '500' },
  { label: t('editor.fontWeight.bold'), value: 'bold' },
];

const eventMetaOf = (t: ReturnType<typeof useTranslation>['t']): Record<WidgetEventType, { label: string; desc: string }> => ({
  click: { label: t('editor.event.click.label'), desc: t('editor.event.click.desc') },
  dblclick: { label: t('editor.event.dblclick.label'), desc: t('editor.event.dblclick.desc') },
  mouseenter: { label: t('editor.event.mouseenter.label'), desc: t('editor.event.mouseenter.desc') },
  mouseleave: { label: t('editor.event.mouseleave.label'), desc: t('editor.event.mouseleave.desc') },
  change: { label: t('editor.event.change.label'), desc: t('editor.event.change.desc') },
  timer: { label: t('editor.event.timer.label'), desc: t('editor.event.timer.desc') },
  dataLoaded: { label: t('editor.event.dataLoaded.label'), desc: t('editor.event.dataLoaded.desc') },
  markerClick: { label: t('editor.event.markerClick.label'), desc: t('editor.event.markerClick.desc') },
});

const actionMetaOf = (t: ReturnType<typeof useTranslation>['t']): Record<WidgetActionType, { label: string; needTarget: boolean }> => ({
  toggle: { label: t('editor.action.toggle.label'), needTarget: true },
  show: { label: t('editor.action.show.label'), needTarget: true },
  hide: { label: t('editor.action.hide.label'), needTarget: true },
  refresh: { label: t('editor.action.refresh.label'), needTarget: true },
  openUrl: { label: t('editor.action.openUrl.label'), needTarget: false },
  toast: { label: t('editor.action.toast.label'), needTarget: false },
  httpRequest: { label: t('editor.action.httpRequest.label'), needTarget: false },
  customScript: { label: t('editor.action.customScript.label'), needTarget: false },
});

export function ConfigPanel() {
  const widgets = useEditorStore((s) => s.widgets);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const screen = useEditorStore((s) => s.screen);

  // 数据集下拉（含 fields，字段映射的列来源）
  const { data: options, run: loadOptions } = useRequest(() => listDatasetOptions());
  useEffect(() => {
    void loadOptions().catch(() => undefined);
  }, [loadOptions]);

  if (selectedIds.length === 0) {
    return <ScreenRootPanel screen={screen} />;
  }

  if (selectedIds.length > 1) {
    const selectedWidgets = widgets.filter((w) => selectedIds.includes(w.id));
    return <BatchConfigPanel selectedWidgets={selectedWidgets} options={options ?? []} />;
  }

  const widget = widgets.find((w) => w.id === selectedIds[0]);
  if (!widget) {
    return <ScreenRootPanel screen={screen} />;
  }
  return <PanelBody key={widget.id} widget={widget} allWidgets={widgets} options={options ?? []} />;
}

function PanelBody({
  widget,
  allWidgets,
  options,
}: {
  widget: Widget;
  allWidgets: Widget[];
  options: DatasetOption[];
}) {
  const { t } = useTranslation('editor');
  const [tab, setTab] = useState<'props' | 'events'>('props');
  const def = getWidgetDef(widget.type);
  const store = useEditorStore.getState();
  const datasetWidgets = allWidgets.filter((w) => w.type === 'dataset');

  const effectiveDatasetId = useMemo(() => {
    if (widget.dataConfig.kind !== 'dataset') return 0;
    const dc = widget.dataConfig;
    if (dc.datasetWidgetId) {
      const dw = datasetWidgets.find((w) => w.id === dc.datasetWidgetId);
      return Number((dw?.option as any)?.datasetId) || (dc.datasetId ?? 0);
    }
    return dc.datasetId ?? 0;
  }, [widget.dataConfig, datasetWidgets]);

  const [boundDataset, setBoundDataset] = useState<DatasetOption | null>(
    () => options.find((o) => o.id === effectiveDatasetId) ?? null,
  );
  const [datasetParams, setDatasetParams] = useState<Array<{ name: string; label: string; required: boolean }>>([]);

  useEffect(() => {
    const ds = options.find((o) => o.id === effectiveDatasetId);
    setBoundDataset(ds ?? null);
  }, [effectiveDatasetId, options]);

  // 绑定数据集后拉参数声明
  useEffect(() => {
    if (!effectiveDatasetId) {
      setDatasetParams([]);
      return;
    }
    let cancelled = false;
    getDataset(effectiveDatasetId)
      .then((d) => {
        if (!cancelled) setDatasetParams(d.params.map((p) => ({ name: p.name, label: p.label, required: p.required })));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [effectiveDatasetId]);

  const patchOption = (patch: WidgetOption): void => store.updateOption(widget.id, patch);
  const patchDataConfig = (dataConfig: DataConfig): void => store.updateDataConfig(widget.id, dataConfig);
  const currentOf = (key: keyof WidgetMapping): string[] => (widget.dataConfig.mapping?.[key] as string[] | undefined) ?? [];
  const anim = normalizeAnimation(widget.option.entrance) as WidgetAnimationConfig;

  const bindDataset = (value: string): void => {
    if (value === '') {
      const defaults = def.defaults();
      patchDataConfig(defaults.dataConfig);
      setBoundDataset(null);
      setDatasetParams([]);
      return;
    }

    if (value.startsWith('widget:')) {
      const targetWId = value.slice('widget:'.length);
      const targetW = datasetWidgets.find((w) => w.id === targetWId);
      const dsId = Number((targetW?.option as any)?.datasetId) || 0;
      const option = options.find((o) => o.id === dsId);
      setBoundDataset(option ?? null);
      patchDataConfig({
        kind: 'dataset',
        datasetWidgetId: targetWId,
        datasetId: dsId || undefined,
        params: {},
        mapping: {},
        refreshInterval: 0,
      });
      return;
    }

    if (value.startsWith('ds:')) {
      const dsId = Number(value.slice('ds:'.length));
      const option = options.find((o) => o.id === dsId);
      setBoundDataset(option ?? null);
      patchDataConfig({
        kind: 'dataset',
        datasetId: dsId,
        datasetWidgetId: undefined,
        params: {},
        mapping: {},
        refreshInterval: widget.dataConfig.kind === 'dataset' ? widget.dataConfig.refreshInterval : 0,
      });
      return;
    }
  };

  const setMapping = (key: keyof WidgetMapping, value: string | string[]): void => {
    // 静态与 dataset 模式同语义：mapping 挂在 dataConfig 上，静态模式按载荷路径（jsonPath）取值
    patchDataConfig({ ...widget.dataConfig, mapping: { ...widget.dataConfig.mapping, [key]: value } });
  };

  // 字段路径选项：dataset 模式取数据集字段元数据；静态模式从载荷中提取叶路径（jsonPath）
  // 若子组件绑定到「数据集」非可视组件（datasetWidgetId），优先用其入池变换后的 columns（含数组拆分的派生列），
  // 未加载或无结果时回退到平台数据集原始字段元数据，保证面板候选不空（M62）。
  const boundDatasetWidgetId = widget.dataConfig.kind === 'dataset' ? widget.dataConfig.datasetWidgetId : undefined;
  const poolColumns = useRuntimeStore((s) =>
    boundDatasetWidgetId ? s.datasetPool[boundDatasetWidgetId]?.result?.columns : undefined,
  );
  const fieldNames =
    widget.dataConfig.kind === 'dataset'
      ? poolColumns?.length
        ? poolColumns.map((c) => c.name)
        : (boundDataset?.fields.map((f) => f.name) ?? [])
      : extractValuePaths(widget.dataConfig.value);
  const columnsEmpty = fieldNames.length === 0;

  // 支持的事件列表
  const supportedEvents: WidgetEventType[] =
    def.supportedEvents ?? (def.isVisual === false ? ['timer'] : ['click', 'dblclick', 'mouseenter', 'mouseleave', 'dataLoaded']);

  return (
    <div className="flex h-full w-80 shrink-0 flex-col overflow-y-auto overflow-x-hidden border-l border-line bg-surface select-none">
      {/* 头部：标题与 Delphi 风格选项卡 */}
      <div className="sticky top-0 z-10 border-b border-line bg-surface">
        <div className="flex items-center justify-between px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-13 font-medium text-ink">{widget.name}</p>
            <p className="text-xs text-ink-3">{t(`def.${def.type}`, { ns: 'widgets' })}</p>
          </div>
          {def.isVisual === false && (
            <span className="rounded-sm bg-brand-subtle px-1.5 py-0.5 text-10 font-mono text-ink-brand">
              {t('editor.nonVisual')}
            </span>
          )}
        </div>

        {/* 属性与事件 Tab */}
        <div className="flex border-t border-line text-xs">
          <button
            type="button"
            onClick={() => setTab('props')}
            className={`flex-1 py-1.5 font-medium transition-colors ${
              tab === 'props' ? 'border-b-2 border-brand text-ink-brand' : 'text-ink-2 hover:text-ink'
            }`}
          >
            {t('editor.tab.props')}
          </button>
          <button
            type="button"
            onClick={() => setTab('events')}
            className={`flex-1 py-1.5 font-medium transition-colors flex items-center justify-center gap-1 ${
              tab === 'events' ? 'border-b-2 border-brand text-ink-brand' : 'text-ink-2 hover:text-ink'
            }`}
          >
            <span>{t('editor.tab.events')}</span>
            {(widget.option?.events?.length ?? 0) > 0 && (
              <span className="size-1.5 rounded-full bg-brand" />
            )}
          </button>
        </div>
      </div>

      {tab === 'props' ? (
        <div className="flex flex-col gap-4 p-3 text-xs text-ink-2">
          {/* 位置尺寸与基础可见性 */}
          <section className="flex flex-col gap-2">
            <p className="font-semibold text-ink">{t('editor.panel.positionSize')}</p>
            <div className="flex flex-col gap-2">
              {(
                [
                  [t('editor.field.x'), 'x'],
                  [t('editor.field.y'), 'y'],
                  [t('editor.field.w'), 'w'],
                  [t('editor.field.h'), 'h'],
                ] as const
              ).map(([label, key]) => (
                <label key={key} className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{label}</span>
                  <div className="w-40 shrink-0">
                    <NumberInput
                      size="sm"
                      value={widget[key]}
                      min={key === 'w' || key === 'h' ? 20 : undefined}
                      onFocus={() => store.beginBatch()}
                      onBlur={() => store.endBatch()}
                      onChange={(v) => {
                        if (v !== null && v !== undefined) {
                          store.updateRect(widget.id, { [key]: v });
                        }
                      }}
                    />
                  </div>
                </label>
              ))}

              {def.isVisual !== false && (
                <label className="flex items-center justify-between gap-2">
                  <span className="shrink-0 whitespace-nowrap">{t('editor.field.rotate')}</span>
                  <div className="w-40 shrink-0">
                    <NumberInput
                      size="sm"
                      value={widget.option?.style?.rotate ?? 0}
                      min={-360}
                      max={360}
                      step={1}
                      onFocus={() => store.beginBatch()}
                      onBlur={() => store.endBatch()}
                      onChange={(v) => {
                        patchOption({
                          style: {
                            ...widget.option?.style,
                            rotate: v ?? 0,
                          },
                        });
                      }}
                    />
                  </div>
                </label>
              )}
            </div>

            <label className="flex items-center justify-between gap-2 pt-1">
              <span className="shrink-0 whitespace-nowrap">{t('editor.field.name')}</span>
              <input
                className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
                value={widget.name}
                onFocus={() => store.beginBatch()}
                onBlur={() => store.endBatch()}
                onChange={(e) => store.updateWidget(widget.id, { name: e.target.value }, { history: false })}
              />
            </label>

            {/* 可视组件默认可见性 */}
            {def.isVisual !== false && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.visible')}</span>
                <Switch
                  size="sm"
                  checked={widget.option?.visible !== false}
                  onChange={(checked) => patchOption({ visible: checked })}
                />
              </div>
            )}
          </section>

          {/* 数据绑定 */}
          {def.slots.length > 0 ? (
            <section className="flex flex-col gap-2">
              <p className="font-semibold text-ink">{t('editor.panel.dataSource')}</p>
              <Select
                placeholder={null}
                options={[
                  { value: '', label: t('editor.option.staticData') },
                  ...datasetWidgets.map((dw) => ({
                    value: `widget:${dw.id}`,
                    label: t('editor.option.canvasDataset', { name: dw.name || t('editor.option.datasetFallback') }),
                  })),
                  ...options.map((o) => ({
                    value: `ds:${o.id}`,
                    label: t('editor.option.platformDataset', { name: o.name }),
                  })),
                ]}
                value={
                  widget.dataConfig.kind === 'dataset'
                    ? widget.dataConfig.datasetWidgetId
                      ? `widget:${widget.dataConfig.datasetWidgetId}`
                      : widget.dataConfig.datasetId
                      ? `ds:${widget.dataConfig.datasetId}`
                      : ''
                    : ''
                }
                onChange={(v) => bindDataset(v)}
              />

              {widget.dataConfig.kind === 'dataset' ? (
                <>
                  {datasetParams.map((p) => (
                    <label key={p.name} className="flex items-center justify-between gap-2">
                      <span className="shrink-0 whitespace-nowrap">
                        {p.label || p.name}
                        {p.required ? <span className="text-danger ml-0.5">*</span> : null}
                      </span>
                      <input
                        className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
                        value={widget.dataConfig.kind === 'dataset' ? (widget.dataConfig.params?.[p.name] ?? '') : ''}
                        onChange={(e) => {
                          if (widget.dataConfig.kind !== 'dataset') return;
                          patchDataConfig({
                            ...widget.dataConfig,
                            params: { ...widget.dataConfig.params, [p.name]: e.target.value },
                          });
                        }}
                      />
                    </label>
                  ))}

                  {def.slots.map((slot) => (
                    <div key={slot.key} className="flex flex-col gap-1">
                      <span className="shrink-0 whitespace-nowrap">{t(`${def.type}.slot.${slot.key}`, { ns: 'widgets' })}</span>
                      {slot.control === 'single' ? (
                        <ComboInput
                          size="sm"
                          clearable
                          placeholder={t('editor.field.jsonPathPlaceholder')}
                          options={fieldNames.map((f) => ({ value: f, label: f }))}
                          value={(widget.dataConfig.mapping?.[slot.key] as string | undefined) ?? ''}
                          onChange={(v) => setMapping(slot.key, v)}
                        />
                      ) : (
                        <MultiPathPicker
                          options={fieldNames}
                          current={(widget.dataConfig.mapping?.[slot.key] as string[] | undefined) ?? []}
                          onToggle={(f, checked) =>
                            setMapping(slot.key, checked ? [...currentOf(slot.key), f] : currentOf(slot.key).filter((x) => x !== f))
                          }
                          onAdd={(p) => setMapping(slot.key, [...currentOf(slot.key), p])}
                          emptyHint={widget.dataConfig.kind === 'dataset' ? t('editor.field.noFieldsDataset') : t('editor.field.noFieldsStatic')}
                        />
                      )}
                    </div>
                  ))}

                  <label className="flex items-center justify-between gap-2">
                    <span className="shrink-0 whitespace-nowrap">{t('editor.field.autoRefresh')}</span>
                    <div className="w-40 shrink-0">
                      <NumberInput
                        size="sm"
                        min={0}
                        value={widget.dataConfig.kind === 'dataset' ? (widget.dataConfig.refreshInterval ?? 0) : 0}
                        onChange={(v) => {
                          if (widget.dataConfig.kind !== 'dataset') return;
                          patchDataConfig({ ...widget.dataConfig, refreshInterval: v ?? 0 });
                        }}
                      />
                    </div>
                  </label>
                  {columnsEmpty && boundDataset ? <p className="text-xs text-ink-3">{t('editor.field.datasetNoFields')}</p> : null}
                </>
              ) : (
                <p className="text-xs text-ink-3">{t('editor.hint.bindDataset')}</p>
              )}
            </section>
          ) : null}

          {/* 标题（ownTitle 组件自带标题系统，不提供通用段） */}
          {def.isVisual !== false && !def.ownTitle && (
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink whitespace-nowrap">{t('editor.panel.title')}</span>
                <Switch
                  size="sm"
                  checked={(widget.option.title?.show ?? false)}
                  onChange={(v) => patchOption({ title: { show: v } })}
                />
              </div>
              {widget.option.title?.show ? (
                <div className="flex flex-col gap-2 pt-1">
                  <label className="flex items-center justify-between gap-2">
                    <span className="shrink-0 whitespace-nowrap">{t('editor.field.titleText')}</span>
                    <input
                      className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
                      placeholder={t('editor.placeholder.titleText')}
                      value={widget.option.title?.text ?? ''}
                      onChange={(e) => patchOption({ title: { text: e.target.value } })}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="shrink-0 whitespace-nowrap">{t('editor.field.titleFontSize')}</span>
                    <div className="w-40 shrink-0">
                      <NumberInput
                        size="sm"
                        min={10}
                        max={72}
                        value={widget.option.title?.fontSize ?? 14}
                        onChange={(v) => patchOption({ title: { fontSize: v ?? 14 } })}
                      />
                    </div>
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="shrink-0 whitespace-nowrap">{t('editor.field.titleColor')}</span>
                    <ColorInput
                                          aria-label={t('editor.field.titleColor')}
                                          value={widget.option.title?.color}
                                          defaultValue="#e6edf7"
                                          onChange={(v) => patchOption({ title: { color: v } })}
                                          className="w-40"
                    />
                  </label>
                </div>
              ) : null}
            </section>
          )}

          {/* 统一动效动画设置（M32：所有可视组件共用同一套属性） */}
          {def.isVisual !== false && (
            <section className="flex flex-col gap-2">
              <p className="font-semibold text-ink">{t('editor.panel.animation')}</p>
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.entrance')}</span>
                <Switch
                  size="sm"
                  checked={anim.enabled}
                  onChange={(v) => patchOption({ entrance: { ...anim, enabled: v } })}
                />
              </div>
              {anim.enabled ? (
                <>
                  <label className="flex items-center justify-between gap-2">
                    <span className="shrink-0 whitespace-nowrap">{t('editor.field.animType')}</span>
                    <Select
                      size="sm"
                      options={ANIMATION_TYPE_OPTIONS.map((o) => ({ value: o.value, label: t(`editor.animType.${o.value}`) }))}
                      value={anim.type}
                      onChange={(v) => patchOption({ entrance: { ...anim, type: v as WidgetAnimationType } })}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="shrink-0 whitespace-nowrap">{t('editor.field.animEasing')}</span>
                    <Select
                      size="sm"
                      options={ANIMATION_EASE_OPTIONS.map((o) => ({ value: o.value, label: t(`editor.animEase.${o.value}`) }))}
                      value={anim.easing}
                      onChange={(v) => patchOption({ entrance: { ...anim, easing: v as WidgetAnimationEase } })}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="shrink-0 whitespace-nowrap">{t('editor.field.animDuration')}</span>
                    <div className="w-40 shrink-0">
                      <NumberInput
                        size="sm"
                        min={0}
                        max={5000}
                        step={100}
                        value={anim.duration}
                        onChange={(v) => patchOption({ entrance: { ...anim, duration: v ?? 800 } })}
                      />
                    </div>
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="shrink-0 whitespace-nowrap">{t('editor.field.animDelay')}</span>
                    <div className="w-40 shrink-0">
                      <NumberInput
                        size="sm"
                        min={0}
                        max={5000}
                        step={100}
                        value={anim.delay}
                        onChange={(v) => patchOption({ entrance: { ...anim, delay: v ?? 0 } })}
                      />
                    </div>
                  </label>
                  {isDistanceAnimation(anim.type) ? (
                    <label className="flex items-center justify-between gap-2">
                      <span className="shrink-0 whitespace-nowrap">{t('editor.field.animDistance')}</span>
                      <div className="w-40 shrink-0">
                        <NumberInput
                          size="sm"
                          min={10}
                          max={500}
                          step={10}
                          value={anim.distance}
                          onChange={(v) => patchOption({ entrance: { ...anim, distance: v ?? 60 } })}
                        />
                      </div>
                    </label>
                  ) : null}
                  <button
                    type="button"
                    className="rounded border border-line py-1 text-xs text-ink-2 transition-colors hover:border-brand hover:text-ink-brand"
                    onClick={() => patchOption({ entrance: { ...anim, replayToken: (anim.replayToken ?? 0) + 1 } })}
                  >
                    {t('editor.action.replayAnim')}
                  </button>
                </>
              ) : null}
            </section>
          )}

          {/* 基础文字与排版 */}
          {def.isVisual !== false && (
            <section className="flex flex-col gap-2">
              <p className="font-semibold text-ink">{t('editor.panel.typography')}</p>
              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.fontFamily')}</span>
                <Select
                  size="sm"
                  className="w-40 shrink-0"
                  value={widget.option.style?.fontFamily ?? ''}
                  onChange={(val) => patchOption({ style: { ...widget.option.style, fontFamily: val } })}
                  options={fontFamilyOptions(t)}
                />
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.fontSize')}</span>
                <div className="w-40 shrink-0">
                  <NumberInput
                    size="sm"
                    min={10}
                    max={72}
                    value={widget.option.style?.fontSize ?? 14}
                    onChange={(v) => patchOption({ style: { ...widget.option.style, fontSize: v ?? 14 } })}
                  />
                </div>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.textColor')}</span>
                <ColorInput
                  aria-label={t('editor.field.textColor')}
                  value={normalizeColor(widget.option.style?.textColor, '#e6edf7')}
                  defaultValue="#e6edf7"
                  onChange={(v) => patchOption({ style: { ...widget.option.style, textColor: v } })}
                  className="w-40"
                />
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.fontWeight')}</span>
                <Select
                  size="sm"
                  className="w-40 shrink-0"
                  value={widget.option.style?.fontWeight ?? 'normal'}
                  onChange={(val) =>
                    patchOption({
                      style: { ...widget.option.style, fontWeight: (val || 'normal') as 'normal' | '500' | 'bold' },
                    })
                  }
                  options={fontWeightOptions(t)}
                />
              </label>
            </section>
          )}

          {/* 容器外观与边框 */}
          {def.isVisual !== false && (
            <section className="flex flex-col gap-2">
              <p className="font-semibold text-ink">{t('editor.panel.container')}</p>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.bgFill')}</span>
                <ColorInput
                                  aria-label={t('editor.field.bgColor')}
                                  value={normalizeColor(widget.option.style?.bgColor, 'transparent')}
                                  defaultValue="transparent"
                                  onChange={(v) => patchOption({ style: { ...widget.option.style, bgColor: v } })}
                                  className="w-40"
                />
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.borderRadius')}</span>
                <div className="w-40 shrink-0">
                  <NumberInput
                    size="sm"
                    min={0}
                    max={50}
                    value={widget.option.style?.borderRadius ?? 0}
                    onChange={(v) => patchOption({ style: { ...widget.option.style, borderRadius: v ?? 0 } })}
                  />
                </div>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.borderWidth')}</span>
                <div className="w-40 shrink-0">
                  <NumberInput
                    size="sm"
                    min={0}
                    max={10}
                    value={widget.option.style?.borderWidth ?? 0}
                    onChange={(v) => patchOption({ style: { ...widget.option.style, borderWidth: v ?? 0 } })}
                  />
                </div>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.borderColor')}</span>
                <ColorInput
                                  aria-label={t('editor.field.borderColorAria')}
                                  value={normalizeColor(widget.option.style?.borderColor, '#4dd0e1')}
                                  defaultValue="#4dd0e1"
                                  onChange={(v) => patchOption({ style: { ...widget.option.style, borderColor: v } })}
                                  className="w-40"
                />
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.padding')}</span>
                <div className="w-40 shrink-0">
                  <NumberInput
                    size="sm"
                    min={0}
                    max={40}
                    value={widget.option.style?.padding ?? 0}
                    onChange={(v) => patchOption({ style: { ...widget.option.style, padding: v ?? 0 } })}
                  />
                </div>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.field.opacity')}</span>
                <div className="flex w-40 shrink-0 items-center gap-2">
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={(widget.option.style?.opacity ?? 1) * 100}
                    onChange={(e) =>
                      patchOption({ style: { ...widget.option.style, opacity: Number(e.target.value) / 100 } })
                    }
                    className="w-full accent-brand"
                  />
                  <span className="w-8 shrink-0 text-right font-mono text-[11px] text-ink-3">
                    {Math.round((widget.option.style?.opacity ?? 1) * 100)}%
                  </span>
                </div>
              </label>
            </section>
          )}

          {/* 组件私有段 */}
          {def.Config ? (
            <section className="flex flex-col gap-2">
              <p className="text-xs font-semibold text-ink-2">{t('editor.section.private', { name: t(`def.${def.type}`, { ns: 'widgets' }) })}</p>
              <def.Config
                widget={widget}
                onChange={patchOption}
                onDataConfigChange={patchDataConfig}
                onRectChange={(rect) => store.updateRect(widget.id, rect)}
              />
            </section>
          ) : null}
        </div>
      ) : (
        /* Delphi 风格事件 (Events) 面板 */
        <EventConfigPanel
          widget={widget}
          allWidgets={allWidgets}
          supportedEvents={supportedEvents}
          onEventsChange={(events) => patchOption({ events })}
        />
      )}
    </div>
  );
}

/**
 * Delphi 风格事件配置面板组件
 */
function EventConfigPanel({
  widget,
  allWidgets,
  supportedEvents,
  onEventsChange,
}: {
  widget: Widget;
  allWidgets: Widget[];
  supportedEvents: WidgetEventType[];
  onEventsChange: (events: WidgetEventBinding[]) => void;
}) {
  const { t } = useTranslation('editor');
  const currentEvents = widget.option?.events ?? [];
  const otherWidgets = allWidgets.filter((w) => w.id !== widget.id);

  const getBinding = (event: WidgetEventType): WidgetEventBinding => {
    return currentEvents.find((e) => e.event === event) ?? { event, actions: [] };
  };

  const updateActions = (event: WidgetEventType, actions: WidgetAction[]) => {
    const nextEvents = currentEvents.filter((e) => e.event !== event);
    if (actions.length > 0) {
      nextEvents.push({ event, actions });
    }
    onEventsChange(nextEvents);
  };

  const addAction = (event: WidgetEventType) => {
    const binding = getBinding(event);
    const newAction: WidgetAction = {
      id: `action-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'toggle',
      targetWidgetId: otherWidgets[0]?.id || '',
    };
    updateActions(event, [...binding.actions, newAction]);
  };

  const removeAction = (event: WidgetEventType, actionId: string) => {
    const binding = getBinding(event);
    updateActions(
      event,
      binding.actions.filter((a) => a.id !== actionId),
    );
  };

  const patchAction = (event: WidgetEventType, actionId: string, patch: Partial<WidgetAction>) => {
    const binding = getBinding(event);
    updateActions(
      event,
      binding.actions.map((a) => (a.id === actionId ? { ...a, ...patch } : a)),
    );
  };

  return (
    <div className="flex flex-col gap-4 p-3">
      <div className="rounded-lg bg-slate-900/60 p-2.5 border border-line text-xs">
        <p className="font-semibold text-ink-brand flex items-center gap-1">
          <Icon name="lightning" size={14} /> {t('editor.events.title')}
        </p>
        <p className="mt-1 text-[11px] text-ink-3">
          {t('editor.events.desc')}
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {supportedEvents.map((eventType) => {
          const meta = eventMetaOf(t)[eventType] ?? { label: eventType, desc: '' };
          const binding = getBinding(eventType);
          const hasActions = binding.actions.length > 0;

          return (
            <div
              key={eventType}
              className={`rounded-lg border transition-all ${
                hasActions ? 'border-brand/40 bg-brand-subtle/20' : 'border-line bg-canvas'
              }`}
            >
              <div className="flex items-center justify-between p-2.5">
                <div>
                  <p className="text-xs font-semibold text-ink">{meta.label}</p>
                  <p className="text-[10px] text-ink-3">{meta.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => addAction(eventType)}
                  className="flex items-center gap-1 rounded bg-brand/10 px-2 py-1 text-[11px] font-medium text-ink-brand hover:bg-brand/20 transition-colors"
                >
                  <Icon name="plus" size={11} />
                  <span>{t('editor.events.addAction')}</span>
                </button>
              </div>

              {/* 动作列表 */}
              {hasActions && (
                <div className="space-y-2 border-t border-line/60 p-2.5 bg-surface/50">
                  {binding.actions.map((action, idx) => {
                    const actionMeta = actionMetaOf(t)[action.type] ?? { label: action.type, needTarget: true };

                    return (
                      <div key={action.id} className="rounded border border-line bg-canvas p-2 text-xs space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] text-ink-3">{t('editor.events.actionNo', { n: idx + 1 })}</span>
                          <button
                            type="button"
                            onClick={() => removeAction(eventType, action.id)}
                            className="text-danger hover:underline text-[11px]"
                          >
                            {t('actions.delete', { ns: 'common' })}
                          </button>
                        </div>

                        {/* 动作类型 */}
                        <label className="flex flex-col gap-1 text-[11px] text-ink-2">
                          {t('editor.events.actionType')}
                          <Select
                            size="sm"
                            className="w-full"
                            value={action.type}
                            onChange={(val) =>
                              patchAction(eventType, action.id, {
                                type: val as WidgetActionType,
                              })
                            }
                            options={Object.entries(actionMetaOf(t)).map(([typeKey, metaInfo]) => ({
                              value: typeKey,
                              label: metaInfo.label,
                            }))}
                          />
                        </label>

                        {/* 目标组件 / 编组 */}
                        {actionMeta.needTarget && (
                          <label className="flex flex-col gap-1 text-[11px] text-ink-2">
                            {t('editor.events.target')}
                            {otherWidgets.length === 0 ? (
                              <p className="text-[11px] text-warning">{t('editor.events.noTargets')}</p>
                            ) : (
                              (() => {
                                const groupMap = new Map<string, Widget[]>();
                                for (const w of allWidgets) {
                                  const gid = w.option?.groupId;
                                  if (gid && typeof gid === 'string') {
                                    const list = groupMap.get(gid) ?? [];
                                    list.push(w);
                                    groupMap.set(gid, list);
                                  }
                                }
                                const groupOptions = [...groupMap.entries()].map(([gid, members]) => ({
                                  value: gid,
                                  label: t('editor.events.groupOption', { name: members[0]?.name, count: members.length }),
                                  optLabel: t('editor.events.groupOptLabel'),
                                }));
                                const singleOptions = otherWidgets.map((w) => ({
                                  value: w.id,
                                  label: `${w.name} (${t(`def.${getWidgetDef(w.type).type}`, { ns: 'widgets' })})`,
                                  optLabel: t('editor.events.singleOptLabel'),
                                }));
                                return (
                                  <Select
                                    size="sm"
                                    className="w-full"
                                    placeholder={t('editor.events.targetPlaceholder')}
                                    value={action.targetWidgetId ?? ''}
                                    onChange={(val) =>
                                      patchAction(eventType, action.id, { targetWidgetId: String(val) })
                                    }
                                    options={[...groupOptions, ...singleOptions]}
                                  />
                                );
                              })()
                            )}
                          </label>
                        )}

                        {/* URL 跳转参数 */}
                        {action.type === 'openUrl' && (
                          <div className="space-y-1.5">
                            <label className="flex flex-col gap-1 text-[11px] text-ink-2">
                              {t('editor.events.url')}
                              <input
                                className={inputCls}
                                placeholder="https://..."
                                value={action.url ?? ''}
                                onChange={(e) => patchAction(eventType, action.id, { url: e.target.value })}
                              />
                            </label>
                            <label className="flex items-center justify-between gap-1.5 text-[11px] text-ink-2">
                              <span>{t('editor.events.windowTarget')}</span>
                              <Select
                                size="sm"
                                className="w-40 shrink-0"
                                value={action.targetWindow ?? '_blank'}
                                onChange={(val) =>
                                  patchAction(eventType, action.id, {
                                    targetWindow: val as '_blank' | '_self',
                                  })
                                }
                                options={[
                                  { value: '_blank', label: t('editor.events.windowBlank') },
                                  { value: '_self', label: t('editor.events.windowSelf') },
                                ]}
                              />
                            </label>
                          </div>
                        )}

                        {/* Toast 提示参数 */}
                        {action.type === 'toast' && (
                          <div className="space-y-1.5">
                            <label className="flex flex-col gap-1 text-[11px] text-ink-2">
                              {t('editor.events.toastContent')}
                              <input
                                className={inputCls}
                                placeholder={t('editor.events.toastPlaceholder')}
                                value={action.message ?? ''}
                                onChange={(e) =>
                                  patchAction(eventType, action.id, { message: e.target.value })
                                }
                              />
                            </label>
                            <label className="flex items-center justify-between gap-1.5 text-[11px] text-ink-2">
                              <span>{t('editor.events.toastType')}</span>
                              <Select
                                size="sm"
                                className="w-40 shrink-0"
                                value={action.toastType ?? 'info'}
                                onChange={(val) =>
                                  patchAction(eventType, action.id, {
                                    toastType: val as 'info' | 'success' | 'warning' | 'error',
                                  })
                                }
                                options={[
                                  { value: 'info', label: t('editor.events.toastInfo') },
                                  { value: 'success', label: t('editor.events.toastSuccess') },
                                  { value: 'warning', label: t('editor.events.toastWarning') },
                                  { value: 'error', label: t('editor.events.toastError') },
                                ]}
                              />
                            </label>
                          </div>
                        )}

                        {/* HTTP 请求参数 */}
                        {action.type === 'httpRequest' && (
                          <div className="space-y-1.5">
                            <div className="grid grid-cols-3 gap-1.5">
                              <label className="flex flex-col gap-1 text-[11px] text-ink-2">
                                <span>{t('editor.events.method')}</span>
                                <Select
                                  size="sm"
                                  className="w-full"
                                  value={action.httpMethod ?? 'GET'}
                                  onChange={(val) =>
                                    patchAction(eventType, action.id, {
                                      httpMethod: val as 'GET' | 'POST' | 'PUT' | 'DELETE',
                                    })
                                  }
                                  options={[
                                    { value: 'GET', label: 'GET' },
                                    { value: 'POST', label: 'POST' },
                                    { value: 'PUT', label: 'PUT' },
                                    { value: 'DELETE', label: 'DELETE' },
                                  ]}
                                />
                              </label>
                              <label className="col-span-2 flex flex-col gap-1 text-[11px] text-ink-2">
                                {t('editor.events.apiUrl')}
                                <input
                                  className={inputCls}
                                  placeholder="https://..."
                                  value={action.url ?? ''}
                                  onChange={(e) => patchAction(eventType, action.id, { url: e.target.value })}
                                />
                              </label>
                            </div>
                            {action.httpMethod && action.httpMethod !== 'GET' && (
                              <label className="flex flex-col gap-1 text-[11px] text-ink-2">
                                {t('editor.events.body')}
                                <textarea
                                  className="h-16 w-full rounded border border-line bg-canvas p-1.5 font-mono text-[10px] text-ink"
                                  placeholder='{"key": "value"}'
                                  value={action.httpBody ?? ''}
                                  onChange={(e) =>
                                    patchAction(eventType, action.id, { httpBody: e.target.value })
                                  }
                                />
                              </label>
                            )}
                            <label className="flex flex-col gap-1 text-[11px] text-ink-2">
                              {t('editor.events.successToast')}
                              <input
                                className={inputCls}
                                placeholder={t('editor.events.successPlaceholder')}
                                value={action.message ?? ''}
                                onChange={(e) =>
                                  patchAction(eventType, action.id, { message: e.target.value })
                                }
                              />
                            </label>
                          </div>
                        )}

                        {/* 自定义 JavaScript 动态沙箱脚本 */}
                        {action.type === 'customScript' && (
                          <div className="space-y-1.5">
                            <label className="flex flex-col gap-1 text-[11px] text-ink-2">
                              <span className="flex items-center justify-between">
                                <span>{t('editor.events.script')}</span>
                                <span className="font-mono text-[10px] text-ink-3">ctx: show, hide, toggle, refresh, toast</span>
                              </span>
                              <textarea
                                className="h-24 w-full rounded border border-line bg-canvas p-1.5 font-mono text-[11px] text-ink leading-relaxed"
                                placeholder={t('editor.events.scriptPlaceholder')}
                                value={action.script ?? ''}
                                onChange={(e) =>
                                  patchAction(eventType, action.id, { script: e.target.value })
                                }
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 规范化色值：非法值回落到 fallback，transparent 与合法 hex/rgba 均可保留 */
function normalizeColor(value: string | undefined, fallback = '#0b1a33'): string {
  if (!value) return fallback;
  const parsed = parseColor(value);
  if (parsed.unset) {
    return value.toLowerCase() === 'transparent' || value.toLowerCase() === 'none' ? 'transparent' : fallback;
  }
  return formatColor(parsed);
}

const presetResolutions = (t: ReturnType<typeof useTranslation>['t']) => [
  { label: t('editor.screen.preset.1080p'), w: 1920, h: 1080 },
  { label: t('editor.screen.preset.2k'), w: 2560, h: 1440 },
  { label: t('editor.screen.preset.4k'), w: 3840, h: 2160 },
  { label: t('editor.screen.preset.laptop'), w: 1366, h: 768 },
  { label: t('editor.screen.preset.portrait'), w: 1080, h: 1920 },
  { label: t('editor.screen.preset.wide'), w: 1440, h: 900 },
  { label: t('editor.screen.preset.720p'), w: 1280, h: 720 },
];

const presetColors = (t: ReturnType<typeof useTranslation>['t']) => [
  { label: t('editor.screen.presetColor.deepSea'), color: '#0b1a33' },
  { label: t('editor.screen.presetColor.midnight'), color: '#030712' },
  { label: t('editor.screen.presetColor.techBlue'), color: '#021b3a' },
  { label: t('editor.screen.presetColor.polarNight'), color: '#000000' },
  { label: t('editor.screen.presetColor.spaceGray'), color: '#0f172a' },
  { label: t('editor.screen.presetColor.titanium'), color: '#1e293b' },
];

function ScreenRootPanel({ screen }: { screen: import('@/types/screen').ScreenMeta | null }) {
  const { t } = useTranslation('editor');
  const store = useEditorStore.getState();

  if (!screen) {
    return (
      <div className="flex h-full w-72 shrink-0 items-center justify-center border-l border-line bg-surface px-4 text-center text-13 text-ink-3">
        {t('editor.screen.loading')}
      </div>
    );
  }

  const patchScreen = (patch: Partial<import('@/types/screen').ScreenMeta>) => {
    store.setScreen(patch);
  };

  return (
    <div className="flex h-full w-80 shrink-0 flex-col overflow-y-auto overflow-x-hidden border-l border-line bg-surface select-none">
      {/* 头部：画布根容器标识 */}
      <div className="sticky top-0 z-10 border-b border-line bg-surface p-3">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-brand/10 text-brand">
            <Icon name="fullscreen" size={16} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-13 font-semibold text-ink">{screen.name || t('editor.screen.rootName')}</p>
            <p className="text-[11px] text-ink-3">{t('editor.screen.rootDesc')}</p>
          </div>
          <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-mono text-ink-brand">
            {screen.width} × {screen.height}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-4 p-3 text-xs text-ink-2">
        {/* 1. 画布尺寸与分辨率 */}
        <section className="flex flex-col gap-2">
          <p className="font-semibold text-ink">{t('editor.screen.resolution')}</p>

          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.presetResolution')}</span>
            <Select
              size="sm"
              className="w-40 shrink-0"
              value={
                presetResolutions(t).some((r) => r.w === screen.width && r.h === screen.height)
                  ? `${screen.width}x${screen.height}`
                  : 'custom'
              }
              onChange={(val) => {
                if (typeof val === 'string' && val !== 'custom') {
                  const [w, h] = val.split('x').map(Number);
                  if (w && h) patchScreen({ width: w, height: h });
                }
              }}
              options={[
                ...presetResolutions(t).map((res) => ({
                  value: `${res.w}x${res.h}`,
                  label: res.label,
                })),
                { value: 'custom', label: t('editor.screen.customResolution') },
              ]}
            />
          </label>

          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.width')}</span>
            <div className="w-40 shrink-0">
              <NumberInput
                size="sm"
                min={320}
                max={7680}
                step={10}
                value={screen.width}
                onChange={(v) => patchScreen({ width: v ?? 1920 })}
              />
            </div>
          </label>

          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.height')}</span>
            <div className="w-40 shrink-0">
              <NumberInput
                size="sm"
                min={240}
                max={4320}
                step={10}
                value={screen.height}
                onChange={(v) => patchScreen({ height: v ?? 1080 })}
              />
            </div>
          </label>

          <label className="flex items-center justify-between gap-2 pt-1">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.fitMode')}</span>
            <Select
              size="sm"
              className="w-40 shrink-0"
              value={screen.fitMode || 'scale'}
              onChange={(val) => patchScreen({ fitMode: val as any })}
              options={[
                { value: 'scale', label: t('editor.screen.fit.scale') },
                { value: 'stretch', label: t('editor.screen.fit.stretch') },
                { value: 'width', label: t('editor.screen.fit.width') },
                { value: 'height', label: t('editor.screen.fit.height') },
              ]}
            />
          </label>
        </section>

        <div className="h-px bg-line" />

        {/* 2. 画布外观与背景 */}
        <section className="flex flex-col gap-2">
          <p className="font-semibold text-ink">{t('editor.screen.appearance')}</p>

          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.bgColor')}</span>
            <ColorInput
                          aria-label={t('editor.screen.bgAria')}
                          value={normalizeColor(screen.bgColor, '#0b1a33')}
                          defaultValue="#0b1a33"
                          onChange={(v) => patchScreen({ bgColor: v })}
                          className="w-40"
            />
          </label>

          {/* 预设科技色块 */}
          <div className="flex items-center justify-between gap-1 pt-0.5">
            {presetColors(t).map((c) => (
              <button
                key={c.color}
                type="button"
                onClick={() => patchScreen({ bgColor: c.color })}
                className={`size-6 rounded-sm border transition-colors hover:border-brand ${
                  screen.bgColor === c.color ? 'border-brand ring-1 ring-brand' : 'border-line/70'
                }`}
                style={{ backgroundColor: c.color }}
                title={`${c.label} (${c.color})`}
              />
            ))}
          </div>

          {/* 内置背景图预选 */}
          <div className="flex flex-col gap-1.5 pt-1 text-ink-2">
            <span className="shrink-0 whitespace-nowrap font-medium text-ink">{t('editor.screen.presetBg')}</span>
            <div className="grid grid-cols-5 gap-1.5">
              <button
                type="button"
                title={t('editor.screen.noBg')}
                aria-label={t('editor.screen.noBg')}
                onClick={() => patchScreen({ bgImage: '' })}
                className={`flex aspect-video items-center justify-center rounded-sm border text-10 text-ink-3 transition-colors hover:border-brand ${
                  !screen.bgImage ? 'border-brand ring-1 ring-brand' : 'border-line/70 border-dashed'
                }`}
              >
                {t('editor.screen.none')}
              </button>
              {BG_PRESETS.map((b) => (
                <button
                  key={b.key}
                  type="button"
                  title={t(`editor.bgPreset.${b.key}`)}
                  aria-label={t('editor.screen.bgAriaItem', { name: t(`editor.bgPreset.${b.key}`) })}
                  onClick={() => patchScreen({ bgImage: screen.bgImage === b.url ? '' : b.url })}
                  className={`aspect-video overflow-hidden rounded-sm border transition-colors hover:border-brand ${
                    screen.bgImage === b.url ? 'border-brand ring-1 ring-brand' : 'border-line/70'
                  }`}
                  style={{
                    backgroundColor: b.fallback,
                    backgroundImage: `url(${b.url})`,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }}
                />
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 pt-1">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.assetImage')}</span>
            <AssetSelect
              kind="image"
              value={screen.bgImage}
              onChange={(url) => patchScreen({ bgImage: url })}
              className="w-40 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-2 pt-1">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.bgUrl')}</span>
            <input
              className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
              placeholder={t('editor.screen.bgUrlPlaceholder')}
              value={screen.bgImage ?? ''}
              onChange={(e) => patchScreen({ bgImage: e.target.value })}
            />
          </label>

          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.theme')}</span>
            <Select
              size="sm"
              className="w-40 shrink-0"
              value={screen.theme || 'dark'}
              onChange={(val) => patchScreen({ theme: val as 'dark' | 'light' })}
              options={[
                { value: 'dark', label: t('editor.screen.themeDark') },
                { value: 'light', label: t('editor.screen.themeLight') },
              ]}
            />
          </label>
        </section>

        <div className="h-px bg-line" />

        {/* 3. 基本信息与备注 */}
        <section className="flex flex-col gap-2">
          <p className="font-semibold text-ink">{t('editor.screen.basicInfo')}</p>

          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.name')}</span>
            <input
              className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
              value={screen.name ?? ''}
              onChange={(e) => patchScreen({ name: e.target.value })}
            />
          </label>

          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.category')}</span>
            <input
              className="h-8 w-40 shrink-0 rounded border border-line bg-canvas px-2 text-xs text-ink"
              value={screen.category ?? ''}
              onChange={(e) => patchScreen({ category: e.target.value })}
            />
          </label>

          <div className="flex flex-col gap-1.5 pt-1">
            <span className="shrink-0 whitespace-nowrap">{t('editor.screen.remark')}</span>
            <textarea
              className="h-16 w-full rounded border border-line bg-canvas p-1.5 text-xs text-ink placeholder:text-ink-3 focus:border-brand focus:outline-none"
              placeholder={t('editor.screen.remarkPlaceholder')}
              value={screen.remark ?? ''}
              onChange={(e) => patchScreen({ remark: e.target.value })}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

/**
 * 多选与编组批量配置面板
 */
function BatchConfigPanel({
  selectedWidgets,
  options,
}: {
  selectedWidgets: Widget[];
  options: DatasetOption[];
}) {
  const { t } = useTranslation('editor');
  const store = useEditorStore.getState();
  const selectedIds = selectedWidgets.map((w) => w.id);

  // 检查编组状态
  const firstGid = selectedWidgets[0]?.option?.groupId;
  const isAllSameGroup = Boolean(firstGid) && selectedWidgets.every((w) => w.option?.groupId === firstGid);

  const allLocked = selectedWidgets.every((w) => w.locked);
  const allHidden = selectedWidgets.every((w) => w.hidden);

  // 从第一个选中的组件提取基准样式值
  const firstStyle = selectedWidgets[0]?.option?.style ?? {};
  const [opacity, setOpacity] = useState<number>(
    typeof firstStyle.opacity === 'number' ? Math.round(firstStyle.opacity * 100) : 100,
  );
  const [borderRadius, setBorderRadius] = useState<number>(firstStyle.borderRadius ?? 0);
  const [bgColor, setBgColor] = useState<string>(firstStyle.bgColor || 'transparent');
  const [borderColor, setBorderColor] = useState<string>(firstStyle.borderColor || '#4dd0e1');
  const [borderWidth, setBorderWidth] = useState<number>(firstStyle.borderWidth ?? 0);
  const [fontFamily, setFontFamily] = useState<string>(firstStyle.fontFamily || '');

  // 统一参数键值
  const [paramKey, setParamKey] = useState<string>('');
  const [paramValue, setParamValue] = useState<string>('');

  // 识别数据类组件
  const dataWidgets = selectedWidgets.filter((w) => {
    const def = getWidgetDef(w.type);
    return def.slots.length > 0 || w.dataConfig.kind === 'dataset';
  });

  const PALETTES = [
    { name: t('editor.palette.techCyan'), primary: '#4dd0e1', colors: ['#4dd0e1', '#2f7fd1', '#00e676', '#ffb74d'] },
    { name: t('editor.palette.auroraGreen'), primary: '#00e676', colors: ['#00e676', '#00b0ff', '#1de9b6', '#76ff03'] },
    { name: t('editor.palette.amberGold'), primary: '#ffb74d', colors: ['#ffb74d', '#ff9100', '#ffd54f', '#ff6d00'] },
    { name: t('editor.palette.electricPurple'), primary: '#b388ff', colors: ['#b388ff', '#7c4dff', '#ea80fc', '#651fff'] },
    { name: t('editor.palette.flameRed'), primary: '#ff5252', colors: ['#ff5252', '#ff1744', '#ff8a80', '#d50000'] },
  ];

  return (
    <div className="flex h-full min-h-0 w-80 shrink-0 flex-col overflow-y-auto overflow-x-hidden border-l border-line bg-surface select-none">
      {/* 头部：多选/编组状态 */}
      <div className="flex shrink-0 items-center justify-between border-b border-line px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded bg-brand/15 text-brand">
            <Icon name="dashboard" size={14} />
          </span>
          <div className="flex flex-col">
            <span className="text-xs font-semibold text-ink">
              {isAllSameGroup ? t('editor.batch.groupConfig') : t('editor.batch.multiConfig')}
            </span>
            <span className="text-[10px] text-ink-3">{t('editor.batch.selectedCount', { count: selectedWidgets.length })}</span>
          </div>
        </div>

        {isAllSameGroup ? (
          <button
            type="button"
            onClick={() => store.ungroupSelected()}
            className="flex items-center gap-1 rounded border border-warning/40 bg-warning/10 px-2 py-1 text-[11px] font-medium text-warning hover:bg-warning/20 transition-colors"
            title={t('editor.batch.ungroupTitle')}
          >
            <Icon name="close" size={11} />
            <span>{t('editor.batch.ungroup')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => store.groupSelected()}
            className="flex items-center gap-1 rounded border border-brand/40 bg-brand/10 px-2 py-1 text-[11px] font-medium text-ink-brand hover:bg-brand/20 transition-colors"
            title={t('editor.batch.groupTitle')}
          >
            <Icon name="plus" size={11} />
            <span>{t('editor.batch.group')}</span>
          </button>
        )}
      </div>

      {/* 快捷操作栏 */}
      <div className="grid grid-cols-4 gap-1.5 border-b border-line/60 bg-canvas/40 p-2 text-xs">
        <button
          type="button"
          onClick={() => selectedIds.forEach((id) => store.toggleHidden(id))}
          className="flex flex-col items-center gap-1 rounded border border-line bg-surface p-1.5 text-[10px] text-ink-2 hover:border-brand/40 hover:text-ink transition-colors"
          title={allHidden ? t('editor.batch.showAllTitle') : t('editor.batch.hideAllTitle')}
        >
          <Icon name={allHidden ? 'eye' : 'close'} size={14} />
          <span>{allHidden ? t('editor.batch.show') : t('editor.batch.hide')}</span>
        </button>

        <button
          type="button"
          onClick={() => selectedIds.forEach((id) => store.toggleLock(id))}
          className="flex flex-col items-center gap-1 rounded border border-line bg-surface p-1.5 text-[10px] text-ink-2 hover:border-brand/40 hover:text-ink transition-colors"
          title={allLocked ? t('editor.batch.unlockAllTitle') : t('editor.batch.lockAllTitle')}
        >
          <Icon name={allLocked ? 'unlock' : 'lock'} size={14} />
          <span>{allLocked ? t('editor.batch.unlock') : t('editor.batch.lock')}</span>
        </button>

        <button
          type="button"
          onClick={() => store.duplicateSelected()}
          className="flex flex-col items-center gap-1 rounded border border-line bg-surface p-1.5 text-[10px] text-ink-2 hover:border-brand/40 hover:text-ink transition-colors"
          title={t('editor.batch.duplicateTitle')}
        >
          <Icon name="fullscreen" size={14} />
          <span>{t('editor.batch.clone')}</span>
        </button>

        <button
          type="button"
          onClick={() => store.removeSelected()}
          className="flex flex-col items-center gap-1 rounded border border-line bg-surface p-1.5 text-[10px] text-danger hover:border-danger/40 hover:bg-danger/10 transition-colors"
          title={t('editor.batch.deleteTitle')}
        >
          <Icon name="close" size={14} />
          <span>{t('actions.delete', { ns: 'common' })}</span>
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-4 text-xs text-ink-2">
        {/* 1. 几何排版与对齐分布 */}
        <section className="space-y-2">
          <span className="font-semibold text-ink flex items-center justify-between">
            <span>{t('editor.batch.alignSection')}</span>
          </span>

          {/* 对齐按钮网格 */}
          <div className="grid grid-cols-6 gap-1 rounded border border-line bg-canvas p-1">
            <button
              type="button"
              onClick={() => store.alignSelected('left')}
              className="flex h-7 items-center justify-center rounded hover:bg-surface text-ink-2 hover:text-ink"
              title={t('editor.align.left')}
            >
              <Icon name="align-left" size={14} />
            </button>
            <button
              type="button"
              onClick={() => store.alignSelected('hcenter')}
              className="flex h-7 items-center justify-center rounded hover:bg-surface text-ink-2 hover:text-ink"
              title={t('editor.align.hcenter')}
            >
              <Icon name="align-center" size={14} />
            </button>
            <button
              type="button"
              onClick={() => store.alignSelected('right')}
              className="flex h-7 items-center justify-center rounded hover:bg-surface text-ink-2 hover:text-ink"
              title={t('editor.align.right')}
            >
              <Icon name="align-right" size={14} />
            </button>
            <button
              type="button"
              onClick={() => store.alignSelected('top')}
              className="flex h-7 items-center justify-center rounded hover:bg-surface text-ink-2 hover:text-ink"
              title={t('editor.align.top')}
            >
              <Icon name="chevron-up" size={14} />
            </button>
            <button
              type="button"
              onClick={() => store.alignSelected('vcenter')}
              className="flex h-7 items-center justify-center rounded hover:bg-surface text-ink-2 hover:text-ink"
              title={t('editor.align.vcenter')}
            >
              <Icon name="menu" size={14} />
            </button>
            <button
              type="button"
              onClick={() => store.alignSelected('bottom')}
              className="flex h-7 items-center justify-center rounded hover:bg-surface text-ink-2 hover:text-ink"
              title={t('editor.align.bottom')}
            >
              <Icon name="chevron-down" size={14} />
            </button>
          </div>

          {/* 均分与层级 */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center gap-1 rounded border border-line bg-canvas p-1">
              <button
                type="button"
                onClick={() => store.distributeSelected('h')}
                className="flex-1 py-1 text-center rounded text-[11px] text-ink-2 hover:bg-surface hover:text-ink"
                title={t('editor.distribute.hTitle')}
              >
                {t('editor.distribute.h')}
              </button>
              <button
                type="button"
                onClick={() => store.distributeSelected('v')}
                className="flex-1 py-1 text-center rounded text-[11px] text-ink-2 hover:bg-surface hover:text-ink"
                title={t('editor.distribute.vTitle')}
              >
                {t('editor.distribute.v')}
              </button>
            </div>

            <div className="flex items-center gap-1 rounded border border-line bg-canvas p-1">
              <button
                type="button"
                onClick={() => store.reorder('top')}
                className="flex-1 py-1 text-center rounded text-[11px] text-ink-2 hover:bg-surface hover:text-ink"
                title={t('editor.layer.topTitle')}
              >
                {t('editor.layer.top')}
              </button>
              <button
                type="button"
                onClick={() => store.reorder('bottom')}
                className="flex-1 py-1 text-center rounded text-[11px] text-ink-2 hover:bg-surface hover:text-ink"
                title={t('editor.layer.bottomTitle')}
              >
                {t('editor.layer.bottom')}
              </button>
            </div>
          </div>
        </section>

        <div className="h-px bg-line/60" />

        {/* 2. 统一样式与主题换肤 */}
        <section className="space-y-3">
          <span className="font-semibold text-ink block">{t('editor.batch.styleSection')}</span>

          {/* 统一透明度 */}
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.batch.opacity')}</span>
            <div className="flex w-40 shrink-0 items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                value={opacity}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setOpacity(val);
                  store.batchUpdateStyle(selectedIds, { opacity: val / 100 });
                }}
                className="w-full accent-brand"
              />
              <span className="w-8 shrink-0 text-right font-mono text-[11px] text-ink-3">{opacity}%</span>
            </div>
          </label>

          {/* 统一圆角 */}
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.batch.radius')}</span>
            <div className="w-40 shrink-0">
              <NumberInput
                size="sm"
                min={0}
                max={64}
                value={borderRadius}
                onChange={(val) => {
                  const n = val ?? 0;
                  setBorderRadius(n);
                  store.batchUpdateStyle(selectedIds, { borderRadius: n });
                }}
              />
            </div>
          </label>

          {/* 统一背景 */}
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.batch.bgFill')}</span>
            <div className="flex w-40 shrink-0 items-center justify-end gap-1.5">
              <ColorInput
                              value={bgColor === 'transparent' ? '#0f172a' : bgColor}
                              onChange={(v) => {
                  setBgColor(v);
                  store.batchUpdateStyle(selectedIds, { bgColor: v });
                }}
                              className="w-44"
              />
              <button
                type="button"
                onClick={() => {
                  setBgColor('transparent');
                  store.batchUpdateStyle(selectedIds, { bgColor: 'transparent' });
                }}
                className={`text-[10px] px-2 py-1 rounded border ${
                  bgColor === 'transparent' ? 'border-brand bg-brand/15 text-brand' : 'border-line text-ink-3 hover:text-ink'
                }`}
              >
                {t('editor.batch.transparent')}
              </button>
            </div>
          </label>

          {/* 统一边框粗细 */}
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.batch.borderWidth')}</span>
            <div className="w-40 shrink-0">
              <NumberInput
                size="sm"
                min={0}
                max={8}
                value={borderWidth}
                onChange={(val) => {
                  const n = val ?? 0;
                  setBorderWidth(n);
                  store.batchUpdateStyle(selectedIds, { borderWidth: n });
                }}
              />
            </div>
          </label>

          {/* 统一边框颜色 */}
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.batch.borderColor')}</span>
            <ColorInput
                          value={borderColor}
                          onChange={(v) => {
                setBorderColor(v);
                store.batchUpdateStyle(selectedIds, { borderColor: v });
              }}
                          className="w-40"
            />
          </label>

          {/* 统一字体系列 */}
          <label className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap">{t('editor.batch.fontFamily')}</span>
            <Select
              size="sm"
              className="w-40 shrink-0"
              value={fontFamily}
              onChange={(val) => {
                const str = String(val ?? '');
                setFontFamily(str);
                store.batchUpdateStyle(selectedIds, { fontFamily: str || undefined });
              }}
              options={fontFamilyOptions(t)}
            />
          </label>

          {/* 统一科技主题色板 */}
          <div className="space-y-1.5 pt-1">
            <span className="shrink-0 whitespace-nowrap font-medium text-ink block">{t('editor.batch.palette')}</span>
            <div className="grid grid-cols-1 gap-1.5">
              {PALETTES.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    // M53：style.colors 全仓无渲染消费（色板一律来自 charts/theme），只保留 live 的边框强调色写入
                    store.batchUpdateStyle(selectedIds, {
                      borderColor: p.primary,
                    });
                    setBorderColor(p.primary);
                  }}
                  className="flex items-center justify-between rounded border border-line bg-canvas px-2 py-1.5 hover:border-brand/50 transition-colors"
                >
                  <span className="text-[11px] text-ink-2">{p.name}</span>
                  <div className="flex items-center gap-1">
                    {p.colors.map((c, i) => (
                      <span key={i} className="size-3.5 rounded-full border border-black/20" style={{ backgroundColor: c }} />
                    ))}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 3. 统一数据源与参数下发 (仅在存在数据组件时展现) */}
        {dataWidgets.length > 0 && (
          <>
            <div className="h-px bg-line/60" />
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink whitespace-nowrap">{t('editor.batch.dataSection')}</span>
                <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[10px] text-ink-brand">
                  {t('editor.batch.dataCount', { count: dataWidgets.length })}
                </span>
              </div>

              {/* 统一绑定数据集 */}
              <label className="flex items-center justify-between gap-2">
                <span className="shrink-0 whitespace-nowrap">{t('editor.batch.bindDataset')}</span>
                <Select
                  size="sm"
                  className="w-40 shrink-0"
                  placeholder={t('editor.batch.datasetPlaceholder')}
                  value=""
                  onChange={(val) => {
                    const dsId = Number(val) || 0;
                    if (dsId > 0) {
                      store.batchUpdateDataset(dataWidgets.map((w) => w.id), dsId);
                    }
                  }}
                  options={options.map((ds) => ({
                    value: ds.id,
                    label: `${ds.name} (ID:${ds.id})`,
                  }))}
                />
              </label>

              {/* 批量注入公共参数 */}
              <div className="rounded border border-line bg-canvas p-2 space-y-2">
                <span className="text-[11px] font-medium text-ink block">{t('editor.batch.paramInject')}</span>
                <div className="flex flex-col gap-1.5">
                  <input
                    placeholder={t('editor.batch.paramNamePlaceholder')}
                    value={paramKey}
                    onChange={(e) => setParamKey(e.target.value)}
                    className="h-7 w-full rounded border border-line bg-surface px-1.5 text-xs text-ink"
                  />
                  <input
                    placeholder={t('editor.batch.paramValuePlaceholder')}
                    value={paramValue}
                    onChange={(e) => setParamValue(e.target.value)}
                    className="h-7 w-full rounded border border-line bg-surface px-1.5 text-xs text-ink"
                  />
                </div>
                <button
                  type="button"
                  disabled={!paramKey.trim()}
                  onClick={() => {
                    if (!paramKey.trim()) return;
                    store.batchUpdateDataParams(dataWidgets.map((w) => w.id), {
                      [paramKey.trim()]: paramValue,
                    });
                    setParamKey('');
                    setParamValue('');
                  }}
                  className="w-full rounded bg-brand/15 py-1 text-xs font-medium text-ink-brand hover:bg-brand/25 disabled:opacity-40 transition-colors"
                >
                  {t('editor.batch.injectAll')}
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * 多选槽位：候选字段勾选 + 自定义 jsonPath 追加输入。
 * 自定义路径（不在候选里）以可移除标签展示，便于识别与撤销。
 */
function MultiPathPicker({
  options,
  current,
  onToggle,
  onAdd,
  emptyHint,
}: {
  options: string[];
  current: string[];
  onToggle: (field: string, checked: boolean) => void;
  onAdd: (path: string) => void;
  emptyHint: string;
}) {
  const { t } = useTranslation('editor');
  const [draft, setDraft] = useState('');
  const trimmed = draft.trim();
  const add = (): void => {
    if (!trimmed || current.includes(trimmed)) return;
    onAdd(trimmed);
    setDraft('');
  };
  const custom = current.filter((p) => !options.includes(p));

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {options.map((f) => (
          <label key={f} className="flex cursor-pointer items-center gap-1">
            <input type="checkbox" checked={current.includes(f)} onChange={(e) => onToggle(f, e.target.checked)} />
            {f}
          </label>
        ))}
        {options.length === 0 ? <span className="text-ink-3">{emptyHint}</span> : null}
      </div>
      {custom.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {custom.map((p) => (
            <span key={p} className="flex items-center gap-0.5 rounded bg-brand/10 px-1.5 py-0.5 font-mono text-[10px] text-ink-brand">
              {p}
              <button
                type="button"
                aria-label={t('editor.multipath.remove', { path: p })}
                className="text-ink-3 transition-colors hover:text-ink"
                onClick={() => onToggle(p, false)}
              >
                <Icon name="close" size={10} strokeWidth={2.2} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-1">
        <input
          type="text"
          className="h-7 w-full rounded border border-line bg-canvas px-2 font-mono text-xs text-ink placeholder:font-sans placeholder:text-ink-3 focus:border-brand focus:outline-none"
          placeholder={t('editor.multipath.placeholder')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          className="h-7 shrink-0 rounded border border-line px-2 text-xs text-ink-2 transition-colors hover:border-brand hover:text-ink-brand disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!trimmed || current.includes(trimmed)}
          onClick={add}
        >
          {t('editor.multipath.add')}
        </button>
      </div>
    </div>
  );
}
