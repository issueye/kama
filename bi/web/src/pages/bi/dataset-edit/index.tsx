/**
 * F07b 数据集编辑（DOC-04 §3.6 / FR-DAT-02~05）。
 * SQL / HTTP / JavaScript 脚本编辑 + 参数表 + analyze 字段推断 + 脚本调试控制台与数据预览。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import {
  analyzeDataset,
  createDataset,
  getDataset,
  previewDataset,
  testScriptDataset,
  updateDataset,
} from '@/api/dataset';
import { listDatasourceOptions } from '@/api/datasource';
import { PageContainer, SplitBody, SplitPage, SplitPane, SplitToolbar } from 'chestnut';
import ScriptEditor from '@/components/biz/ScriptEditor';
import {
  Button,
  Checkbox,
  Dropdown,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  Input,
  Select,
  Skeleton,
  Switch,
  Table,
  Textarea,
  toast,
  type TableColumn,
} from 'chestnut';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import { useTabTitle } from '@aluka/admin-web';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import type { EnableStatus } from '@/types/common';
import { PERM } from '@/types/permission';
import type { DatasetField, DatasetParam, QueryResult, QueryRow } from '@/types/dataset';
import { formatCellValue } from '@/utils/format';

interface FormState {
  name: string;
  datasourceId: number | null;
  status: EnableStatus;
  remark: string;
  sqlText: string;
}

const EMPTY_FORM: FormState = { name: '', datasourceId: null, status: 1, remark: '', sqlText: '' };

const SCRIPT_TEMPLATES: Array<{ key: string; code: string }> = [
  {
    key: 'datasetEdit.tpl.mockTrend',
    code: `// 基于入参生成动态时间序列趋势
const base = Number(params.base || 1000);
const months = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const list = months.map((m, i) => ({
  month: m,
  sales: Math.round(base * (1 + i * 0.1) + Math.sin(i) * 100),
  orders: Math.round(base * 0.2 + i * 15)
}));
console.log('生成月份条数:', list.length);
return list;`,
  },
  {
    key: 'datasetEdit.tpl.httpApi',
    code: `// 脚本内发起安全 HTTP GET 请求并加工清洗
const res = http.get('https://api.github.com/repos/issueye/bi');
console.log('拉取仓库信息完成:', res.full_name);
return [
  { metric: 'Stars 关注度', count: res.stargazers_count || 0 },
  { metric: 'Forks 衍生分支', count: res.forks_count || 0 },
  { metric: 'Open Issues 待办', count: res.open_issues_count || 0 }
];`,
  },
  {
    key: 'datasetEdit.tpl.aggregate',
    code: `// 复杂聚合运算与条件分组
const categories = ['电子产品', '日用百货', '食品饮料', '美妆个护', '运动户外'];
const factor = Number(params.rate || 1.2);
const result = categories.map((cat, idx) => ({
  category: cat,
  revenue: Math.round((idx + 1) * 3500 * factor),
  profitRatio: Number(((idx * 4.5 + 12) / 100).toFixed(3))
}));
console.log('分类聚合生成完毕');
return result;`,
  },
  {
    key: 'datasetEdit.tpl.singleObject',
    code: `// 直接返回对象：单记录对象会规整为一行，字段自动推断（字典对象同样支持）
const target = Number(params.target || 10000);
const actual = Math.round(target * 1.28);
console.log('目标完成度:', (actual / target * 100).toFixed(1) + '%');
return {
  title: '年度销售额',
  value: actual,
  target: target,
  completion: Number((actual / target).toFixed(4))
};`,
  },
  {
    key: 'datasetEdit.tpl.dbQuery',
    code: `// db.query(数据源ID, SQL, 参数对象)：只读 SELECT，:name 由参数对象绑定
const r = db.query(2, 'SELECT month, amount FROM sales WHERE year = :year ORDER BY month', { year: 2026 });
console.log('查询行数:', r.total);
// 可继续加工：聚合为单个对象返回（也可以直接 return r.rows）
return {
  totalAmount: r.rows.reduce((s, row) => s + Number(row.amount || 0), 0),
  months: r.rows.map((row) => row.month),
  list: r.rows
};`,
  },
];

function snapshotOf(form: FormState, params: DatasetParam[]): string {
  return JSON.stringify({ form, params });
}

export default function DatasetEditPage() {
  const perm = usePermission();
  const navigate = useNavigate();
  const { t } = useTranslation('bi');
  const { id } = useParams<{ id: string }>();
  const pathname = useLocation().pathname;
  const numericId = id && id !== 'new' ? Number(id) : null;
  const isNew = numericId === null;

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [params, setParams] = useState<DatasetParam[]>([]);
  const [fields, setFields] = useState<DatasetField[]>([]);
  const [snapshot, setSnapshot] = useState('');
  const [loadingDetail, setLoadingDetail] = useState(!isNew);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [testingScript, setTestingScript] = useState(false);
  const [scriptLogs, setScriptLogs] = useState<string[]>([]);
  const [sqlError, setSqlError] = useState<string | null>(null);

  // 预览
  const [previewParams, setPreviewParams] = useState<Record<string, string>>({});
  const [previewResult, setPreviewResult] = useState<QueryResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const { data: dsData, run: loadDsOptions } = useRequest(() => listDatasourceOptions());
  const dsOptions = dsData ?? [];
  const { error: detailError, run: loadDetail } = useRequest((qid: number) => getDataset(qid));

  useEffect(() => {
    void loadDsOptions().catch(() => undefined);
  }, [loadDsOptions]);

  useEffect(() => {
    if (isNew || numericId === null) {
      setLoadingDetail(false);
      return;
    }
    setLoadingDetail(true);
    setLoadError(null);
    loadDetail(numericId)
      .then((d) => {
        if (!d) return;
        const nextForm: FormState = {
          name: d.name,
          datasourceId: d.datasourceId,
          status: d.status,
          remark: d.remark,
          sqlText: d.sqlText,
        };
        setForm(nextForm);
        setParams(d.params);
        setFields(d.fields);
        setSnapshot(snapshotOf(nextForm, d.params));
      })
      .catch((err: unknown) => setLoadError(err instanceof ApiError ? err : null))
      .finally(() => setLoadingDetail(false));
  }, [isNew, numericId, loadDetail]);

  const selectedDs = useMemo(() => dsOptions.find((d) => d.id === form.datasourceId), [dsOptions, form.datasourceId]);
  const isHttp = selectedDs?.type === 'http';
  const isScript = selectedDs?.type === 'script';

  const dirty = useMemo(() => snapshot !== '' && snapshot !== snapshotOf(form, params), [snapshot, form, params]);

  // 离开拦截：脏标记登记到全局，点标签/侧栏/浏览器后退都会先确认（UnsavedGuard + useLeaveConfirm）
  useUnsavedChanges(dirty);
  // 标签栏标题：不发布的话，列表页与各编辑页都叫「数据集管理」，几个标签长得一模一样；
  // 详情名还没加载出来时传 undefined，回落到菜单名。
  // pathname 显式传入：组件库不引 react-router，读不到 location（见 chestnut/src/tabs.ts）。
  useTabTitle(
    pathname,
    isNew
      ? t('datasetEdit.createTitle')
      : form.name
        ? t('datasetEdit.editTitle', { name: form.name })
        : undefined,
  );

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  /** 参数增删后同步预览参数默认值 */
  const updateParams = useCallback((next: DatasetParam[]): void => {
    setParams(next);
    setPreviewParams((prev) => {
      const merged: Record<string, string> = {};
      for (const p of next) merged[p.name] = prev[p.name] ?? p.defaultValue;
      return merged;
    });
  }, []);

  const addParam = (): void => {
    updateParams([...params, { name: `param${params.length + 1}`, label: '', defaultValue: '', required: false }]);
  };

  const patchParam = (index: number, patch: Partial<DatasetParam>): void => {
    updateParams(params.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const removeParam = (index: number): void => {
    updateParams(params.filter((_, i) => i !== index));
  };

  /** analyze：用参数 defaultValue 作为推断值 */
  const runAnalyze = async (): Promise<void> => {
    if (!form.datasourceId) {
      setSqlError(t('datasetEdit.error.selectDatasource'));
      return;
    }
    if (!form.sqlText.trim()) {
      setSqlError(isScript ? t('datasetEdit.error.scriptRequired') : t('datasetEdit.error.sqlRequired'));
      return;
    }
    setAnalyzing(true);
    setSqlError(null);
    try {
      const resp = await analyzeDataset({
        datasourceId: form.datasourceId,
        sqlText: form.sqlText,
        params: Object.fromEntries(params.map((p) => [p.name, p.defaultValue])),
      });
      setFields(resp.fields);
      toast.success(t('datasetEdit.fieldsDetected', { count: resp.fields.length }));
    } catch (err) {
      setSqlError(err instanceof ApiError ? `${err.message}（${err.code}）` : t('datasetEdit.error.analyze'));
    } finally {
      setAnalyzing(false);
    }
  };

  /** 脚本专属在线调试运行 */
  const runTestScript = async (): Promise<void> => {
    if (!form.sqlText.trim()) {
      setSqlError(t('datasetEdit.error.scriptRequired'));
      return;
    }
    setTestingScript(true);
    setSqlError(null);
    setPreviewError(null);
    try {
      const filled = Object.fromEntries(
        Object.entries(previewParams).filter(([, v]) => v !== ''),
      );
      const res = await testScriptDataset({
        script: form.sqlText,
        params: filled,
      });
      setPreviewResult(res.result);
      setScriptLogs(res.logs || []);
      setFields(res.result.columns);
      toast.success(t('datasetEdit.testSuccess', { ms: res.durationMs }));
    } catch (err) {
      setSqlError(err instanceof ApiError ? `${err.message}（${err.code}）` : t('datasetEdit.error.scriptRun'));
      setPreviewError(err instanceof ApiError ? err.message : t('datasetEdit.error.run'));
    } finally {
      setTestingScript(false);
    }
  };

  const runPreview = async (): Promise<void> => {
    if (numericId === null) {
      if (isScript) {
        await runTestScript();
      }
      return;
    }
    const missing = params.filter((p) => p.required && !(previewParams[p.name] ?? '').trim());
    if (missing.length > 0) {
      setPreviewError(t('datasetEdit.error.missingParams', { names: missing.map((p) => p.label || p.name).join('、') }));
      return;
    }
    setPreviewing(true);
    setPreviewError(null);
    try {
      const filled = Object.fromEntries(
        Object.entries(previewParams).filter(([, v]) => v !== ''),
      );
      const result = await previewDataset(numericId, { params: filled, limit: 50 });
      setPreviewResult(result);
    } catch (err) {
      setPreviewResult(null);
      setPreviewError(err instanceof ApiError ? `${err.message}（${err.code}）` : t('datasetEdit.error.preview'));
    } finally {
      setPreviewing(false);
    }
  };

  const submit = async (): Promise<void> => {
    const errs: string[] = [];
    if (!form.name.trim()) errs.push(t('datasetEdit.required.name'));
    if (!form.datasourceId) errs.push(t('datasetEdit.required.datasource'));
    if (!form.sqlText.trim()) errs.push(isScript ? t('datasetEdit.required.script') : 'SQL');
    if (errs.length > 0) {
      setSqlError(t('datasetEdit.error.fillRequired', { names: errs.join('、') }));
      return;
    }
    setSaving(true);
    setSqlError(null);
    try {
      const payload = {
        name: form.name,
        datasourceId: form.datasourceId as number,
        remark: form.remark,
        sqlText: form.sqlText,
        params,
        status: form.status,
      };
      if (numericId !== null) {
        await updateDataset(numericId, payload);
        toast.success(t('datasetEdit.saved'));
        setSnapshot(snapshotOf(form, params));
      } else {
        const created = await createDataset(payload);
        toast.success(t('datasetEdit.created'));
        setSnapshot(snapshotOf(form, params));
        navigate(`/bi/dataset/${created.id}`, { replace: true });
      }
    } catch (err) {
      setSqlError(err instanceof ApiError ? `${err.message}（${err.code}）` : t('datasetEdit.error.save'));
    } finally {
      setSaving(false);
    }
  };

  const previewColumns = useMemo<TableColumn<QueryRow>[]>(() => {
    if (!previewResult) return [];
    return previewResult.columns.map((c) => ({
      key: c.name,
      title: c.label || c.name,
      ellipsis: true,
      render: (row) => (
        <span className={c.dataType === 'NUMBER' ? 'text-right font-mono tabular-nums' : ''}>
          {formatCellValue(row[c.name] ?? null)}
        </span>
      ),
    }));
  }, [previewResult]);

  /** 左栏顶栏文案：编辑器类型标题 + 该类型的使用提示（仅取既有 i18n key） */
  const editorSectionTitle = isScript
    ? t('datasetEdit.section.script')
    : isHttp
      ? t('datasetEdit.section.http')
      : t('datasetEdit.section.sql');
  const editorHint = isScript
    ? t('datasetEdit.hint.script')
    : isHttp
      ? t('datasetEdit.hint.http')
      : t('datasetEdit.hint.sql');

  if (numericId !== null && (loadError || detailError)) {
    const err = loadError ?? detailError;
    return (
      <PageContainer title={isNew ? t('datasetEdit.createTitle') : t('datasetEdit.editTitle', { name: form.name || '' })} onBack={() => navigate('/bi/dataset')}>
        <div className="p-8">
          <ErrorState
            description={err?.message}
            traceId={err?.traceId}
            onRetry={() => (numericId !== null ? void loadDetail(numericId).catch(() => undefined) : undefined)}
          />
        </div>
      </PageContainer>
    );
  }

  if (loadingDetail) {
    return (
      <PageContainer title={isNew ? t('datasetEdit.createTitle') : t('datasetEdit.editTitle', { name: form.name || '' })} onBack={() => navigate('/bi/dataset')}>
        <div className="space-y-4 p-4">
          <Skeleton height={36} width="40%" />
          <Skeleton height={200} />
          <Skeleton height={120} />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer
      title={isNew ? t('datasetEdit.createTitle') : t('datasetEdit.editTitle', { name: form.name || '' })}
      onBack={() => navigate('/bi/dataset')}
      padded={false}
      actions={
        <>
          {isScript ? (
            <Button onClick={() => void runTestScript()} loading={testingScript}>
              {t('datasetEdit.runDebug')}
            </Button>
          ) : !isNew && perm.has(PERM.DATASET_QUERY) ? (
            <Button onClick={() => void runPreview()} loading={previewing}>
              {t('actions.preview', { ns: 'common' })}
            </Button>
          ) : null}
          {perm.has(PERM.DATASET_CREATE) || perm.has(PERM.DATASET_UPDATE) ? (
            <Button variant="primary" icon="save" loading={saving} onClick={() => void submit()}>
              {t('actions.save', { ns: 'common' })}
            </Button>
          ) : null}
        </>
      }
    >
      <SplitPage>
        {/* 左栏（main 档）：编辑器 + 控制台 + 字段 + 预览；长内容只在 SplitBody 内列内滚动 */}
        <SplitPane>
          <SplitToolbar>
            <div className="flex min-w-0 items-center gap-3">
              <span className="min-w-0 truncate text-14 font-semibold text-ink">{editorSectionTitle}</span>
              {isScript && (
                <Dropdown
                  align="left"
                  menuClassName="min-w-[240px]"
                  items={SCRIPT_TEMPLATES.map((tpl) => ({
                    key: tpl.key,
                    label: t(tpl.key),
                    onSelect: () => {
                      setForm((f) => ({ ...f, sqlText: tpl.code }));
                      toast.success(t('datasetEdit.templateInserted', { name: t(tpl.key) }));
                    },
                  }))}
                  trigger={
                    <span className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded border border-line bg-canvas px-2.5 text-xs font-medium text-brand transition-colors hover:border-brand/50 hover:bg-hover">
                      <span>{t('datasetEdit.insertTemplate')}</span>
                      <Icon name="chevron-down" size={12} className="text-ink-3" />
                    </span>
                  }
                />
              )}
            </div>
            <div className="flex min-w-0 items-center justify-end gap-2">
              <span className="min-w-0 truncate text-12 text-ink-3" title={editorHint}>
                {editorHint}
              </span>
              {isScript ? (
                <Button size="sm" className="shrink-0" onClick={() => void runTestScript()} loading={testingScript}>
                  {t('datasetEdit.runTest')}
                </Button>
              ) : perm.has(PERM.DATASET_PREVIEW) ? (
                <Button size="sm" className="shrink-0" onClick={() => void runAnalyze()} loading={analyzing}>
                  {t('datasetEdit.analyzeFields')}
                </Button>
              ) : null}
            </div>
          </SplitToolbar>
          <SplitBody className="flex flex-col gap-3">
            {/* SQL / 脚本 / API 请求编辑 */}
            <section className="rounded-lg border border-line bg-surface p-4">
              {isScript ? (
                <ScriptEditor
                  value={form.sqlText}
                  onChange={(v) => setForm((f) => ({ ...f, sqlText: v }))}
                  placeholder={t('datasetEdit.scriptPlaceholder')}
                />
              ) : (
                <Textarea
                  value={form.sqlText}
                  onChange={(e) => setForm((f) => ({ ...f, sqlText: e.target.value }))}
                  rows={12}
                  className="font-mono text-13"
                  placeholder={
                    isHttp
                      ? t('datasetEdit.httpPlaceholder')
                      : t('datasetEdit.sqlPlaceholder')
                  }
                  spellCheck={false}
                />
              )}
              {sqlError ? (
                <div className="mt-2 rounded border-l-[3px] border-danger bg-sunken px-3 py-2 text-13 text-ink-2" role="alert">
                  {sqlError}
                </div>
              ) : null}
            </section>

            {/* 控制台日志 (脚本模式时显示) */}
            {isScript && scriptLogs.length > 0 ? (
              <section className="rounded-lg border border-line bg-sunken p-3 font-mono text-xs">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-semibold text-brand">{t('datasetEdit.consoleOutput')}</span>
                  <span className="text-11 text-ink-3">{t('datasetEdit.logCount', { count: scriptLogs.length })}</span>
                </div>
                <div className="flex max-h-36 flex-col gap-1 overflow-y-auto text-ink-2">
                  {scriptLogs.map((log, i) => (
                    <div key={i} className="whitespace-pre-wrap break-all leading-relaxed">
                      <span className="mr-2 text-ink-3">[{i + 1}]</span>
                      {log}
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* 字段列表 */}
            <section className="rounded-lg border border-line bg-surface">
              <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h2 className="text-14 font-semibold">{fields.length > 0 ? t('datasetEdit.fieldsTitleWithCount', { count: fields.length }) : t('datasetEdit.fieldsTitle')}</h2>
                <span className="text-xs text-ink-3">{t('datasetEdit.fieldsHint')}</span>
              </header>
              <div className="p-4">
                {fields.length === 0 ? (
                  <p className="py-4 text-center text-13 text-ink-3">
                    {t('datasetEdit.noFields', { action: isScript ? t('datasetEdit.runTest') : t('datasetEdit.analyzeFields') })}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {fields.map((f) => (
                      <span
                        key={f.name}
                        className="inline-flex items-center gap-1.5 rounded border border-line bg-canvas px-2 py-1 text-xs"
                      >
                        <span className="font-mono">{f.name}</span>
                        <span className="text-ink-3">{f.dataType}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* 数据预览 */}
            <section className="rounded-lg border border-line bg-surface">
              <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h2 className="text-14 font-semibold">{t('datasetEdit.previewTitle')}</h2>
                <span className="text-xs text-ink-3">{t('datasetEdit.previewHint')}</span>
              </header>
              <div className="flex flex-col gap-3 p-4">
                {params.length > 0 ? (
                  <div className="flex flex-wrap items-end gap-3">
                    {params.map((p) => (
                      <Field key={p.name} label={p.label || p.name} required={p.required} className="w-44">
                        <Input
                          value={previewParams[p.name] ?? ''}
                          onChange={(e) => setPreviewParams((prev) => ({ ...prev, [p.name]: e.target.value }))}
                        />
                      </Field>
                    ))}
                  </div>
                ) : null}
                {previewError ? (
                  <ErrorState compact description={previewError} onRetry={() => void runPreview()} />
                ) : null}
                {previewResult ? (
                  <Table
                    bordered={false}
                    columns={previewColumns}
                    dataSource={previewResult.rows}
                    rowKey={(_, i) => i}
                    emptyText={t('datasetEdit.emptyResult')}
                  />
                ) : (
                  <EmptyState
                    title={isScript ? t('datasetEdit.previewEmpty.script') : t('datasetEdit.previewEmpty.preview')}
                    icon="table"
                  />
                )}
              </div>
            </section>
          </SplitBody>
        </SplitPane>

        {/* 右栏（medium 档）：基本信息 + 入参声明 */}
        <SplitPane width="medium">
          <SplitToolbar>
            <span className="truncate text-14 font-semibold text-ink">{t('datasetEdit.basicInfo')}</span>
          </SplitToolbar>
          <SplitBody className="flex flex-col gap-3">
            <section className="rounded-lg border border-line bg-surface p-4">
              <div className="space-y-3">
                <Field label={t('fields.name', { ns: 'common' })} required>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder={t('datasetEdit.namePlaceholder')}
                    maxLength={64}
                  />
                </Field>
                <Field label={t('datasetEdit.field.datasource')} required>
                  <Select
                    value={form.datasourceId !== null ? String(form.datasourceId) : ''}
                    onChange={(v) => setForm((f) => ({ ...f, datasourceId: v ? Number(v) : null }))}
                    options={dsOptions.map((d) => ({
                      value: String(d.id),
                      label: `${d.name} (${d.type})`,
                    }))}
                    placeholder={t('datasetEdit.datasourcePlaceholder')}
                  />
                </Field>
                <Field label={t('fields.status', { ns: 'common' })}>
                  <div className="flex items-center gap-2 pt-1">
                    <Switch
                      checked={form.status === 1}
                      onChange={(v) => setForm((f) => ({ ...f, status: v ? 1 : 0 }))}
                    />
                    <span className="text-13 text-ink-2">{form.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })}</span>
                  </div>
                </Field>
                <Field label={t('fields.remark', { ns: 'common' })}>
                  <Textarea
                    value={form.remark}
                    onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))}
                    rows={3}
                    placeholder={t('datasetEdit.remarkPlaceholder')}
                  />
                </Field>
              </div>
            </section>

            {/* 查询参数 */}
            <section className="rounded-lg border border-line bg-surface p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-14 font-semibold">{t('datasetEdit.paramsTitle')}</h2>
                  <p className="text-xs text-ink-3">{t('datasetEdit.paramsHint')}</p>
                </div>
                <Button size="sm" onClick={addParam}>
                  {t('datasetEdit.addParam')}
                </Button>
              </div>

              {params.length === 0 ? (
                <p className="py-3 text-center text-13 text-ink-3">{t('datasetEdit.noParams')}</p>
              ) : (
                <div className="space-y-2">
                  {params.map((p, idx) => (
                    <div key={idx} className="rounded border border-line bg-canvas p-2 text-13">
                      <div className="flex items-center justify-between">
                        <Input
                          value={p.name}
                          onChange={(e) => patchParam(idx, { name: e.target.value })}
                          placeholder={t('datasetEdit.paramNamePlaceholder')}
                          className="w-32 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => removeParam(idx)}
                          className="text-xs text-danger hover:underline"
                        >
                          {t('actions.delete', { ns: 'common' })}
                        </button>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Input
                          value={p.label}
                          onChange={(e) => patchParam(idx, { label: e.target.value })}
                          placeholder={t('datasetEdit.paramLabelPlaceholder')}
                          className="text-xs"
                        />
                        <Input
                          value={p.defaultValue}
                          onChange={(e) => patchParam(idx, { defaultValue: e.target.value })}
                          placeholder={t('datasetEdit.paramDefaultPlaceholder')}
                          className="text-xs"
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <Checkbox
                          checked={p.required}
                          onChange={(checked) => patchParam(idx, { required: checked })}
                          label={t('datasetEdit.requiredLabel')}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </SplitBody>
        </SplitPane>
      </SplitPage>
    </PageContainer>
  );
}
