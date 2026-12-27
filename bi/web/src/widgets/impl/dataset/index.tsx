/**
 * 非可视组件：Dataset 数据集组件（DOC-03 §7.1 / Delphi TDataSet 模式）。
 * 设计态：展示 Delphi 经典 48x48 数据库小图标卡片，可自由拖放与选中配置；
 * 运行态：不占位，在后台负责拉取和维护指定数据集的数据结果，广播至全局数据池供图表消费，并在就绪后派发 'dataLoaded' 事件。
 * M37 字段控制：支持对输出字段排序 / 改展示名 / 显隐（fieldConfig），入池前经 applyFieldConfig 纯变换，
 * 下游组件无需感知即可消费变换后的 QueryResult。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getDataset, listDatasetOptions } from '@/api/dataset';
import { queryDatasetResult } from '@/utils/request-cache';
import { Icon } from 'chestnut';
import { Button, Field, IconButton, Input, NumberInput, Select, Switch, type SelectOption } from 'chestnut';
import { dispatchWidgetEvent, useRuntimeStore } from '@/hooks/useWidgetEvents';
import type { Dataset, DatasetOption, QueryResult } from '@/types/dataset';
import type { WidgetConfigProps, WidgetDef, WidgetRenderProps } from '../../types';
import { applyFieldConfig, effectiveRules, SPLIT_LIMIT_DEFAULT, SPLIT_LIMIT_MAX, type DatasetFieldRule } from './fieldConfig';

export interface DatasetWidgetOption {
  datasetId: number;
  autoLoad: boolean;
  params: Record<string, string>;
  /** 字段输出规则：数组顺序即输出列顺序；undefined = 按数据集原始字段透传 */
  fieldConfig?: DatasetFieldRule[];
}

const DEFAULT_OPT: DatasetWidgetOption = {
  datasetId: 0,
  autoLoad: true,
  params: {},
};

export const datasetDef: WidgetDef = {
  type: 'dataset',
  label: '数据集',
  icon: 'database',
  group: 'logic',
  isVisual: false,
  supportedEvents: ['dataLoaded'],
  size: { w: 48, h: 48 },
  slots: [],
  defaults: () => ({
    option: {
      ...DEFAULT_OPT,
      title: { show: false, text: '', color: '#e6edf7', fontSize: 14 },
      style: { bgColor: 'transparent', borderRadius: 4, opacity: 1 },
    },
    dataConfig: { kind: 'static', value: { text: '' } },
  }),
  Render: DatasetRender,
  Config: DatasetConfig,
};

function DatasetRender({ widget }: WidgetRenderProps) {
  const { t } = useTranslation('widgets');
  const opt: DatasetWidgetOption = {
    ...DEFAULT_OPT,
    ...(widget.option as Partial<DatasetWidgetOption>),
  };
  const refreshCounter = useRuntimeStore((s) => s.refreshCounters[widget.id] ?? 0);
  /** 最近一次查询的原始结果：字段配置变化时在此基础上重新变换，避免重新请求 */
  const rawRef = useRef<QueryResult | null>(null);

  // 运行态后台数据加载与同步
  useEffect(() => {
    if (!opt.datasetId || opt.autoLoad === false) return;

    let mounted = true;
    rawRef.current = null;
    useRuntimeStore.getState().setDatasetLoading(widget.id, true);

    queryDatasetResult(opt.datasetId, opt.params)
      .then((res: QueryResult) => {
        if (!mounted) return;
        rawRef.current = res;
        const transformed = applyFieldConfig(res, opt.fieldConfig);
        useRuntimeStore.getState().setDatasetResult(widget.id, transformed);
        dispatchWidgetEvent(widget, 'dataLoaded', transformed);
      })
      .catch((err: Error) => {
        if (!mounted) return;
        useRuntimeStore.getState().setDatasetError(widget.id, err.message || t('dataset.loadFailed'));
      });

    return () => {
      mounted = false;
    };
    // 仅真实取数输入变化时重新请求；fieldConfig 是纯前端变换，由下方 effect 增量重发布
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.id, opt.datasetId, opt.autoLoad, JSON.stringify(opt.params), refreshCounter]);

  // 字段配置变化：对最近一次原始结果重新变换入池，下游即时联动（不重新请求）
  useEffect(() => {
    if (!rawRef.current) return;
    useRuntimeStore
      .getState()
      .setDatasetResult(widget.id, applyFieldConfig(rawRef.current, opt.fieldConfig));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.id, JSON.stringify(opt.fieldConfig ?? null)]);

  // 设计态展示 Delphi 风格小徽章
  return (
    <div className="flex size-full items-center justify-center p-1">
      <div
        className="flex size-full flex-col items-center justify-center rounded-sm border p-2"
        style={{ background: 'var(--screen-panel, rgb(17 30 52 / .72))', borderColor: 'rgb(var(--screen-palette-3, 251 191 119) / .4)' }}
      >
        <div className="flex size-8 items-center justify-center rounded-md bg-amber-500/15 text-amber-400">
          <Icon name="database" size={18} />
        </div>
        <span className="mt-1 truncate text-11 font-medium" style={{ color: 'rgb(var(--screen-text, 230 237 247))' }}>
          {widget.name || '数据集'}
        </span>
        <span className="text-[9px] font-mono text-amber-400/80">
          {opt.datasetId ? `ID:${opt.datasetId}` : '未绑定'}
        </span>
      </div>
    </div>
  );
}

function DatasetConfig({ widget, onChange }: WidgetConfigProps) {
  const { t } = useTranslation('widgets');
  const opt: DatasetWidgetOption = {
    ...DEFAULT_OPT,
    ...(widget.option as Partial<DatasetWidgetOption>),
  };

  const [dsList, setDsList] = useState<DatasetOption[]>([]);
  const [datasetDetail, setDatasetDetail] = useState<Dataset | null>(null);

  // 挂载时立即拉取数据集下拉选项
  useEffect(() => {
    let cancelled = false;
    listDatasetOptions()
      .then((list) => {
        if (!cancelled) setDsList(list ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // 绑定数据集变化时拉取详情
  useEffect(() => {
    if (!opt.datasetId) {
      setDatasetDetail(null);
      return;
    }
    let cancelled = false;
    getDataset(opt.datasetId)
      .then((d) => {
        if (!cancelled) setDatasetDetail(d);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [opt.datasetId]);

  const patch = (p: Partial<DatasetWidgetOption>) => {
    onChange({ ...opt, ...p });
  };

  const dsOptions: SelectOption<string>[] = dsList.map((d) => ({
    label: d.name,
    value: String(d.id),
  }));

  const fieldMetas = datasetDetail?.fields ?? [];
  /** 有效规则 = 已配置顺序在前 + 数据集新增字段尾部追加（与运行时 applyFieldConfig 同一推导） */
  const fieldRules = useMemo(
    () => (fieldMetas.length ? effectiveRules(fieldMetas.map((f) => f.name), opt.fieldConfig) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datasetDetail, opt.fieldConfig],
  );

  const setFieldRules = (next: DatasetFieldRule[]) => patch({ fieldConfig: next });

  const moveRule = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    const current = fieldRules[index];
    const adjacent = fieldRules[target];
    if (!current || !adjacent) return;
    const next = [...fieldRules];
    next[index] = adjacent;
    next[target] = current;
    setFieldRules(next);
  };

  const updateRule = (name: string, p: Partial<DatasetFieldRule>) => {
    setFieldRules(fieldRules.map((r) => (r.name === name ? { ...r, ...p } : r)));
  };

  const isCustomized = (opt.fieldConfig?.length ?? 0) > 0;
  const allHidden = fieldRules.length > 0 && fieldRules.every((r) => r.hidden);

  return (
    <div className="flex flex-col gap-3 text-xs text-ink-2">
      <Field label={t('dataset.config.bind')} required hint={t('dataset.config.bindHint')}>
        <Select
          options={dsOptions}
          placeholder={t('dataset.config.bindPlaceholder')}
          value={opt.datasetId ? String(opt.datasetId) : ''}
          onChange={(v) => patch({ datasetId: Number(v) || 0, fieldConfig: undefined })}
        />
      </Field>

      <label className="flex items-center justify-between">
        <span>{t('dataset.config.autoLoad')}</span>
        <Switch
          size="sm"
          checked={opt.autoLoad !== false}
          onChange={(checked) => patch({ autoLoad: checked })}
        />
      </label>

      {/* 参数初始值列表 */}
      {datasetDetail && datasetDetail.params && datasetDetail.params.length > 0 ? (
        <div className="flex flex-col gap-2 rounded border border-line bg-canvas p-2">
          <span className="font-semibold text-ink">{t('dataset.config.paramsTitle')}</span>
          {datasetDetail.params.map((p) => {
            const val = opt.params?.[p.name] ?? p.defaultValue ?? '';
            return (
              <Field key={p.name} label={`${p.label || p.name} (: ${p.name})`} required={p.required}>
                <Input
                  value={val}
                  onChange={(e) =>
                    patch({
                      params: {
                        ...opt.params,
                        [p.name]: e.target.value,
                      },
                    })
                  }
                  placeholder={p.defaultValue || t('dataset.config.paramValuePlaceholder')}
                />
              </Field>
            );
          })}
        </div>
      ) : null}

      {/* M37 字段配置：顺序 / 展示名 / 显隐，入池前变换，下游组件自动生效 */}
      {fieldMetas.length > 0 ? (
        <div className="flex flex-col gap-2 rounded border border-line bg-canvas p-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">{t('dataset.config.fieldsTitle')}</span>
            <Button
              size="sm"
              variant="ghost"
              disabled={!isCustomized}
              onClick={() => patch({ fieldConfig: undefined })}
            >
              {t('dataset.config.resetFields')}
            </Button>
          </div>
          <span className="text-[10px] text-ink-3">
            {t('dataset.config.fieldsHint')}
          </span>
          {fieldRules.map((rule, i) => {
            const meta = fieldMetas.find((f) => f.name === rule.name);
            return (
              <div key={rule.name} className="flex items-start gap-1.5">
                <div className="flex shrink-0 flex-col">
                  <IconButton
                    icon="chevron-up"
                    label={t('dataset.config.moveUp', { name: rule.name })}
                    size="sm"
                    variant="ghost"
                    disabled={i === 0}
                    onClick={() => moveRule(i, -1)}
                  />
                  <IconButton
                    icon="chevron-down"
                    label={t('dataset.config.moveDown', { name: rule.name })}
                    size="sm"
                    variant="ghost"
                    disabled={i === fieldRules.length - 1}
                    onClick={() => moveRule(i, 1)}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] text-ink-3" title={`${rule.name} · ${meta?.dataType ?? ''}`}>
                    {rule.name}
                    <span className="ml-1 opacity-70">{meta?.dataType}</span>
                  </div>
                  <Input
                    value={rule.label ?? ''}
                    placeholder={t('dataset.config.labelPlaceholder')}
                    onChange={(e) => updateRule(rule.name, { label: e.target.value || undefined })}
                  />
                  {/* M62 数组按索引拆分为多列：仅数组列可选 */}
                  <div className="mt-1 flex items-center gap-1.5">
                    <Select
                      size="sm"
                      className="min-w-0 flex-1"
                      value={rule.split?.mode ?? ''}
                      placeholder={t('dataset.config.noSplit')}
                      options={[{ value: 'array-by-index', label: t('dataset.config.splitByIndex') }]}
                      onChange={(v) =>
                        updateRule(rule.name, { split: v === 'array-by-index' ? { mode: 'array-by-index', limit: SPLIT_LIMIT_DEFAULT } : undefined })
                      }
                    />
                    {rule.split?.mode === 'array-by-index' ? (
                      <div className="w-20 shrink-0">
                        <NumberInput
                          size="sm"
                          min={1}
                          max={SPLIT_LIMIT_MAX}
                          value={rule.split.limit ?? SPLIT_LIMIT_DEFAULT}
                          onChange={(v) => updateRule(rule.name, { split: { mode: 'array-by-index', limit: v ?? SPLIT_LIMIT_DEFAULT } })}
                        />
                      </div>
                    ) : null}
                  </div>
                </div>
                <IconButton
                  icon={rule.hidden ? 'eye-off' : 'eye'}
                  label={rule.hidden ? t('dataset.config.show', { name: rule.name }) : t('dataset.config.hide', { name: rule.name })}
                  size="sm"
                  variant="ghost"
                  tooltip={null}
                  onClick={() => updateRule(rule.name, { hidden: rule.hidden ? undefined : true })}
                />
              </div>
            );
          })}
          {allHidden ? <span className="text-[10px] text-danger">{t('dataset.config.allHidden')}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
