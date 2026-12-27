/**
 * F06 数据源管理（DOC-04 §3.5 / FR-DS-*）。
 * 表单按 type 切换字段（JDBC 三兄弟 / SQLite 文件路径）；表单内测试连接展示耗时与原因；
 * 口令列恒显掩码，编辑留空表示不改密；被引用删除失败时给出引用数。
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import {
  createDatasource,
  deleteDatasource,
  listDatasources,
  testDatasource,
  testExistingDatasource,
  updateDatasource,
  updateDatasourceStatus,
} from '@/api/datasource';
import { PageContainer } from 'chestnut';
import { SearchBar, SearchField } from 'chestnut';
import { StatusDot } from 'chestnut';
import {
  Button,
  confirm,
  Drawer,
  ErrorState,
  Field,
  Input,
  NumberInput,
  Pagination,
  Select,
  Switch,
  Table,
  Tag,
  toast,
  type SelectOption,
  type TableColumn,
} from 'chestnut';
import { QuotaHint } from '@/components/biz/QuotaHint';
import { useListQuery } from '@/hooks/useListQuery';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import type { EnableStatus, RefCountData } from '@/types/common';
import { ERR } from '@/types/common';
import { PERM } from '@/types/permission';
import {
  PASSWORD_MASK,
  type Datasource,
  type DatasourceForm,
  type DatasourceListReq,
  type DatasourceTestReq,
  type DatasourceTestResult,
  type DatasourceType,
  type JdbcDatasourceForm,
} from '@/types/datasource';
import { formatDate } from '@/utils/format';

const TYPE_OPTIONS: SelectOption<DatasourceType>[] = [
  { value: 'mysql', label: 'MySQL' },
  { value: 'postgres', label: 'PostgreSQL' },
  { value: 'sqlserver', label: 'SQL Server' },
  { value: 'sqlite', label: 'SQLite' },
  { value: 'http', label: 'HTTP / Web API' },
];

const TYPE_TAG: Record<DatasourceType, 'brand' | 'success' | 'warning' | 'info'> = {
  mysql: 'brand',
  postgres: 'success',
  sqlserver: 'warning',
  sqlite: 'info',
  http: 'warning',
  script: 'brand',
};

const DEFAULT_PORTS: Record<Extract<DatasourceType, 'mysql' | 'postgres' | 'sqlserver'>, number> = {
  mysql: 3306,
  postgres: 5432,
  sqlserver: 1433,
};

const TYPE_FILTER: SelectOption[] = TYPE_OPTIONS;

/** 表单状态：host 类与 filePath 类字段并存，按 type 提交时裁剪（避免受控切换丢值） */
interface FormState {
  name: string;
  type: DatasourceType;
  host: string;
  port: number | null;
  username: string;
  password: string;
  databaseName: string;
  schemaName: string;
  extraParams: string;
  filePath: string;
  status: EnableStatus;
  remark: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  type: 'mysql',
  host: '',
  port: 3306,
  username: '',
  password: '',
  databaseName: '',
  schemaName: '',
  extraParams: '',
  filePath: '',
  status: 1,
  remark: '',
};

function formFromRow(row: Datasource): FormState {
  return {
    name: row.name,
    type: row.type,
    host: row.host,
    port: row.port || null,
    username: row.username,
    password: '',
    databaseName: row.databaseName,
    schemaName: row.schemaName,
    extraParams: row.extraParams,
    filePath: row.filePath,
    status: row.status,
    remark: row.remark,
  };
}

/** 按类型把表单状态裁剪成契约请求体 */
function toPayload(form: FormState): DatasourceForm {
  const base = { name: form.name.trim(), status: form.status, remark: form.remark };
  if (form.type === 'sqlite') {
    return { ...base, type: 'sqlite', filePath: form.filePath.trim() };
  }
  if (form.type === 'http') {
    return {
      ...base,
      type: 'http',
      host: form.host.trim(),
      password: form.password === PASSWORD_MASK ? '' : form.password,
      extraParams: form.extraParams.trim(),
    };
  }
  if (form.type === 'script') {
    // 内置脚本引擎仅供脚本数据集使用：管理页列表已过滤、表单不提供该类型，此处仅为类型收窄
    throw new Error('内置脚本引擎数据源不支持通过数据源管理编辑');
  }
  const jdbc: JdbcDatasourceForm = {
    ...base,
    type: form.type,
    host: form.host.trim(),
    port: form.port ?? 0,
    username: form.username.trim(),
    // 留空或等于掩码 = 不修改已存口令（DOC-04 §3.5）
    password: form.password === PASSWORD_MASK ? '' : form.password,
    databaseName: form.databaseName.trim(),
    schemaName: form.schemaName.trim(),
    extraParams: form.extraParams.trim(),
  };
  return jdbc;
}

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 20,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  name: undefined as string | undefined,
  type: undefined as DatasourceType | undefined,
};

export default function DatasourcePage() {
  const perm = usePermission();
  const { t } = useTranslation('bi');
  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.name === 'string' ? query.name : '');
  const [typeFilter, setTypeFilter] = useState<string>(typeof query.type === 'string' ? query.type : '');
  const { data, loading, error, run } = useRequest((q: DatasourceListReq) => listDatasources(q));

  const [drawer, setDrawer] = useState<{ open: boolean; row: Datasource | null }>({ open: false, row: null });
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<DatasourceTestResult | null>(null);

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  const applySearch = (): void => {
    patchQuery({
      page: 1,
      name: keyword.trim() || undefined,
      type: (typeFilter || undefined) as DatasourceType | undefined,
    });
  };

  const openCreate = (): void => {
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setTestResult(null);
    setDrawer({ open: true, row: null });
  };

  const openEdit = (row: Datasource): void => {
    setForm(formFromRow(row));
    setFieldErrors({});
    setTestResult(null);
    setDrawer({ open: true, row });
  };

  const switchType = (type: DatasourceType): void => {
    setForm((f) => ({
      ...f,
      type,
      port: type === 'sqlite' || type === 'http' ? null : (DEFAULT_PORTS[type as keyof typeof DEFAULT_PORTS] ?? f.port),
    }));
    setTestResult(null);
  };

  const validate = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = t('datasource.validation.name');
    if (form.type === 'sqlite') {
      if (!form.filePath.trim()) errs.filePath = t('datasource.validation.filePath');
      return errs;
    }
    if (form.type === 'http') {
      if (!form.host.trim()) errs.host = t('datasource.validation.baseUrl');
      return errs;
    }
    if (!form.host.trim()) errs.host = t('datasource.validation.host');
    if (!form.port) errs.port = t('datasource.validation.port');
    if (!form.username.trim()) errs.username = t('datasource.validation.username');
    if (!form.databaseName.trim()) errs.databaseName = t('datasource.validation.database');
    if (!drawer.row && !form.password) errs.password = t('datasource.validation.password');
    return errs;
  };

  const submit = async (): Promise<void> => {
    const errs = validate();
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setSaving(true);
    try {
      const payload = toPayload(form);
      if (drawer.row) {
        await updateDatasource(drawer.row.id, payload);
        toast.success(t('datasource.saved'));
      } else {
        await createDatasource(payload);
        toast.success(t('datasource.created'));
      }
      setDrawer({ open: false, row: null });
      void run(query).catch(() => undefined);
    } catch (err) {
      if (err instanceof ApiError) {
        const data = err.data as { fieldErrors?: Record<string, string> } | undefined;
        if (data?.fieldErrors && Object.keys(data.fieldErrors).length > 0) setFieldErrors(data.fieldErrors);
        else toast.error(err.message);
      } else {
        toast.error(t('datasource.error.save'));
      }
    } finally {
      setSaving(false);
    }
  };

  /** 表单内测试连接：编辑态带上 id，掩码口令由后端复用库中已存值 */
  const testConnection = async (): Promise<void> => {
    const errs = validate();
    // 测试连接只校验连接必需项，口令留空在编辑态是合法的
    const connErrs = { ...errs };
    if (!drawer.row && !form.password) delete connErrs.password;
    if (Object.keys(connErrs).length > 0) {
      setFieldErrors(connErrs);
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const payload = {
        ...toPayload(form),
        password: form.password,
        id: drawer.row?.id,
      } as DatasourceTestReq;
      const result = await testDatasource(payload);
      setTestResult(result);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('datasource.error.test'));
    } finally {
      setTesting(false);
    }
  };

  const testRow = async (row: Datasource): Promise<void> => {
    toast.info(t('datasource.testing'), { key: 'ds-test' });
    try {
      const result = await testExistingDatasource(row.id);
      if (result.success) {
        toast.success(t('datasource.testSuccess', { name: row.name, ms: result.elapsedMs }));
      } else {
        toast.error(t('datasource.testFailed', { name: row.name, reason: result.reason }), { duration: 6000 });
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('datasource.error.test'));
    }
  };

  const toggleStatus = async (row: Datasource, next: boolean): Promise<void> => {
    try {
      await updateDatasourceStatus(row.id, { status: next ? 1 : 0 });
      toast.success(next ? t('datasource.enabled') : t('datasource.disabled'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('datasource.error.operation'));
    }
  };

  const removeRow = async (row: Datasource): Promise<void> => {
    const ok = await confirm({
      title: t('datasource.confirmDelete.title', { name: row.name }),
      content:
        row.datasetCount > 0
          ? t('datasource.confirmDelete.referenced', { count: row.datasetCount })
          : t('datasource.confirmDelete.content'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteDatasource(row.id);
      toast.success(t('datasource.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      if (err instanceof ApiError && err.code === ERR.DS_REFERENCED) {
        const ref = (err.data as RefCountData | undefined)?.refCount;
        toast.error(t('datasource.error.referenced', { count: ref ?? t('datasource.refUnknown') }), { duration: 6000 });
      } else {
        toast.error(err instanceof ApiError ? err.message : t('datasource.error.delete'));
      }
    }
  };

  const columns: TableColumn<Datasource>[] = [
    {
      key: 'id',
      title: 'ID',
      width: 70,
      render: (r) => <span className="font-mono text-ink-3">{r.id}</span>,
    },
    { key: 'name', title: t('fields.name', { ns: 'common' }), dataIndex: 'name', width: 180, ellipsis: true },
    {
      key: 'type',
      title: t('datasource.col.type'),
      width: 110,
      render: (r) => <Tag tone={TYPE_TAG[r.type]}>{r.type}</Tag>,
    },
    {
      key: 'target',
      title: t('datasource.col.target'),
      ellipsis: true,
      render: (r) => (
        <span className="font-mono text-13 text-ink-2">
          {r.type === 'sqlite' ? r.filePath : `${r.host}:${r.port}/${r.databaseName}`}
        </span>
      ),
    },
    { key: 'datasetCount', title: t('datasource.col.datasets'), dataIndex: 'datasetCount', width: 80, align: 'right' },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 90,
      align: 'center',
      render: (r) =>
        perm.has(PERM.DATASOURCE_STATUS) ? (
          <Switch checked={r.status === 1} size="sm" onChange={(v) => void toggleStatus(r, v)} />
        ) : (
          <StatusDot tone={r.status === 1 ? 'success' : 'neutral'} text={r.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })} />
        ),
    },
    {
      key: 'updatedAt',
      title: t('fields.updatedAt', { ns: 'common' }),
      width: 160,
      render: (r) => <span className="text-ink-2">{formatDate(r.updatedAt)}</span>,
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 170,
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1 whitespace-nowrap">
          {perm.has(PERM.DATASOURCE_TEST) ? (
            <Button variant="ghost" size="sm" onClick={() => void testRow(r)}>
              {t('datasource.actions.test')}
            </Button>
          ) : null}
          {perm.has(PERM.DATASOURCE_UPDATE) ? (
            <Button variant="ghost" size="sm" onClick={() => openEdit(r)}>
              {t('actions.edit', { ns: 'common' })}
            </Button>
          ) : null}
          {perm.has(PERM.DATASOURCE_DELETE) ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-danger/10"
              onClick={() => void removeRow(r)}
            >
              {t('actions.delete', { ns: 'common' })}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  // 系统内置脚本引擎数据源仅服务于脚本数据集，不在管理列表中展示（数据源管理不再提供 script 类型）
  const rows = (data?.list ?? []).filter((r) => r.type !== 'script');

  return (
    <>
      <PageContainer
        title={t('datasource.title')}
        actions={
          perm.has(PERM.DATASOURCE_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={openCreate}>
              {t('datasource.createDatasource')}
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-3">
          <SearchBar onSearch={applySearch} onReset={() => { setKeyword(''); setTypeFilter(''); patchQuery({ page: 1, name: undefined, type: undefined }); }} loading={loading}>
        <SearchField label={t('fields.name', { ns: 'common' })}>
          <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t('datasource.searchNamePlaceholder')} className="w-44" />
        </SearchField>
        <SearchField label={t('datasource.field.type')}>
          <Select options={TYPE_FILTER} value={typeFilter} onChange={(v) => setTypeFilter(v)} className="w-36" />
        </SearchField>
      </SearchBar>

      {error && !data ? (
        <ErrorState description={error.message} traceId={error.traceId} onRetry={() => void run(query).catch(() => undefined)} />
      ) : (
        <Table
          columns={columns}
          dataSource={rows}
          rowKey={(r) => r.id}
          loading={loading}
          footer={
            <div className="flex items-center justify-end">
              <QuotaHint limit={data?.quotaLimit} className="mr-auto" />
              <Pagination
                page={data?.page ?? 1}
                pageSize={data?.pageSize ?? 20}
                total={data?.total ?? 0}
                onChange={(page, pageSize) => patchQuery({ page, pageSize })}
              />
            </div>
          }
        />
      )}
        </div>
      </PageContainer>

      {/* 新建 / 编辑抽屉 */}
      <Drawer
        open={drawer.open}
        onClose={() => setDrawer({ open: false, row: null })}
        title={drawer.row ? t('datasource.editTitle', { name: drawer.row.name }) : t('datasource.createDatasource')}
        description={t('datasource.description')}
        width={480}
        footer={
          <>
            <Button onClick={() => setDrawer({ open: false, row: null })}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button onClick={() => void testConnection()} loading={testing}>
              {t('datasource.actions.testConnection')}
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void submit()}>
              {t('actions.save', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label={t('datasource.field.type')} required hint={t('datasource.field.typeHint')}>
            <Select
              options={TYPE_OPTIONS}
              value={form.type}
              onChange={(v) => switchType((v || 'mysql') as DatasourceType)}
            />
          </Field>
          <Field label={t('fields.name', { ns: 'common' })} required error={fieldErrors.name}>
            <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} invalid={Boolean(fieldErrors.name)} />
          </Field>

          {form.type === 'http' ? (
            <>
              <Field label="Base URL" required error={fieldErrors.host} hint={t('datasource.field.baseUrlHint')}>
                <Input
                  value={form.host}
                  onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))}
                  placeholder="https://api.example.com"
                  invalid={Boolean(fieldErrors.host)}
                />
              </Field>
              <Field
                label="API Token / Key"
                error={fieldErrors.password}
                hint={drawer.row ? t('datasource.field.tokenHintEdit') : t('datasource.field.tokenHintCreate')}
              >
                <Input
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder={drawer.row ? PASSWORD_MASK : t('datasource.field.tokenPlaceholder')}
                />
              </Field>
              <Field label={t('datasource.field.headers')} hint={t('datasource.field.headersHint')}>
                <Input
                  value={form.extraParams}
                  onChange={(e) => setForm((f) => ({ ...f, extraParams: e.target.value }))}
                  className="font-mono"
                  placeholder='{"Accept": "application/json"}'
                />
              </Field>
            </>
          ) : form.type === 'sqlite' ? (
            <Field label={t('datasource.field.file')} required error={fieldErrors.filePath} hint={t('datasource.field.fileHint')}>
              <Input
                value={form.filePath}
                onChange={(e) => setForm((f) => ({ ...f, filePath: e.target.value }))}
                className="font-mono"
                placeholder="data/demo.db"
                invalid={Boolean(fieldErrors.filePath)}
              />
            </Field>
          ) : (
            <>
              <div className="grid grid-cols-[1fr_130px] gap-3">
                <Field label={t('datasource.field.host')} required error={fieldErrors.host}>
                  <Input value={form.host} onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))} placeholder="127.0.0.1" invalid={Boolean(fieldErrors.host)} />
                </Field>
                <Field label={t('datasource.field.port')} required error={fieldErrors.port}>
                  <NumberInput value={form.port} onChange={(v) => setForm((f) => ({ ...f, port: v }))} min={1} max={65535} invalid={Boolean(fieldErrors.port)} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('datasource.field.username')} required error={fieldErrors.username}>
                  <Input value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} invalid={Boolean(fieldErrors.username)} />
                </Field>
                <Field
                  label={t('datasource.field.password')}
                  required={!drawer.row}
                  error={fieldErrors.password}
                  hint={drawer.row ? t('datasource.field.passwordEditHint') : undefined}
                >
                  <Input
                    type="password"
                    value={form.password}
                    onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                    placeholder={drawer.row ? PASSWORD_MASK : ''}
                    invalid={Boolean(fieldErrors.password)}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('datasource.field.database')} required error={fieldErrors.databaseName}>
                  <Input value={form.databaseName} onChange={(e) => setForm((f) => ({ ...f, databaseName: e.target.value }))} invalid={Boolean(fieldErrors.databaseName)} />
                </Field>
                <Field label="Schema" hint={t('datasource.field.schemaHint')}>
                  <Input value={form.schemaName} onChange={(e) => setForm((f) => ({ ...f, schemaName: e.target.value }))} />
                </Field>
              </div>
              <Field label={t('datasource.field.extraParams')} hint={t('datasource.field.extraParamsHint')}>
                <Input value={form.extraParams} onChange={(e) => setForm((f) => ({ ...f, extraParams: e.target.value }))} className="font-mono" />
              </Field>
            </>
          )}

          <Field label={t('fields.status', { ns: 'common' })}>
            <div className="flex h-8 items-center">
              <Switch
                checked={form.status === 1}
                onChange={(v) => setForm((f) => ({ ...f, status: v ? 1 : 0 }))}
                label={form.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })}
              />
            </div>
          </Field>
          <Field label={t('fields.remark', { ns: 'common' })}>
            <Input value={form.remark} onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))} />
          </Field>

          {/* 测试连接结果（契约：失败也是 200 + success=false，不走异常分支） */}
          {testResult ? (
            <div
              className={`rounded border-l-[3px] px-3 py-2 text-13 ${
                testResult.success
                  ? 'border-success bg-sunken text-success'
                  : 'border-danger bg-sunken text-ink-2'
              }`}
              role="status"
            >
              {testResult.success ? (
                <>
                  {t('datasource.connectSuccess', { ms: testResult.elapsedMs, info: testResult.serverInfo ? ` · ${testResult.serverInfo}` : '' })}
                </>
              ) : (
                <>{t('datasource.connectFailed', { reason: testResult.reason || t('datasource.unknownReason') })}</>
              )}
            </div>
          ) : null}
        </div>
      </Drawer>
    </>
  );
}
