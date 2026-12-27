/**
 * 字典管理（DOC-04 §3.17）：左侧字典类型列表 + 右侧数据项表格的主从布局。
 * 类型 code 创建后不可修改；数据项在类型内 value 唯一；删除类型会级联软删其数据项。
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import {
  createDictData,
  createDictType,
  deleteDictData,
  deleteDictType,
  listDictData,
  listDictTypes,
  updateDictData,
  updateDictType,
} from '@/api/dict';
import { PageContainer, SplitBody, SplitPage, SplitPane, SplitToolbar } from 'chestnut';
import { StatusDot } from 'chestnut';
import {
  Button,
  confirm,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  NumberInput,
  Pagination,
  Switch,
  Table,
  toast,
  type TableColumn,
  cn,
} from 'chestnut';
import { useListQuery } from '@/hooks/useListQuery';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import type { EnableStatus, FieldErrorsData } from '@/types/common';
import { PERM } from '@/types/permission';
import type { DictData, DictType } from '@/types/dict';
import { formatDate } from '@/utils/format';

/** A0100 的字段级错误落到对应输入框，其余统一 toast（DOC-04 §1.3） */
function handleFormError(err: unknown, setFieldErrors: (next: Record<string, string>) => void, saveFailedMessage: string): void {
  if (err instanceof ApiError) {
    const fe = (err.data as FieldErrorsData | undefined)?.fieldErrors;
    if (fe && Object.keys(fe).length > 0) setFieldErrors(fe);
    else toast.error(err.message);
    return;
  }
  toast.error(saveFailedMessage);
}

interface TypeFormState {
  name: string;
  code: string;
  remark: string;
  status: EnableStatus;
}

interface DataFormState {
  label: string;
  value: string;
  sort: number;
  remark: string;
  status: EnableStatus;
}

const EMPTY_TYPE_FORM: TypeFormState = { name: '', code: '', remark: '', status: 1 };
const EMPTY_DATA_FORM: DataFormState = { label: '', value: '', sort: 0, remark: '', status: 1 };

/** 左栏筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 20,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  keyword: undefined as string | undefined,
};

export default function DictPage() {
  const perm = usePermission();
  const { t } = useTranslation('system');

  // ---------- 字典类型（左栏） ----------
  const [typeQuery, patchTypeQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [typeKeyword, setTypeKeyword] = useState<string>(typeof typeQuery.keyword === 'string' ? typeQuery.keyword : '');
  const { data: typeData, loading: typeLoading, error: typeError, run: runTypes } = useRequest((q: typeof typeQuery) =>
    listDictTypes(q),
  );
  const [selectedType, setSelectedType] = useState<DictType | null>(null);

  const [typeEditor, setTypeEditor] = useState<{ open: boolean; target: DictType | null }>({ open: false, target: null });
  const [typeForm, setTypeForm] = useState<TypeFormState>(EMPTY_TYPE_FORM);
  const [typeErrors, setTypeErrors] = useState<Record<string, string>>({});
  const [savingType, setSavingType] = useState(false);

  // 选中类型可能在翻页/刷新后来自旧数据，用 id 从最新列表找回
  const currentType = typeData?.list.find((t) => t.id === selectedType?.id) ?? null;

  // ---------- 数据项（右栏） ----------
  const { data: dataRows, loading: dataLoading, error: dataError, run: runData } = useRequest((type: string) =>
    listDictData(type),
  );
  const [dataEditor, setDataEditor] = useState<{ open: boolean; target: DictData | null }>({ open: false, target: null });
  const [dataForm, setDataForm] = useState<DataFormState>(EMPTY_DATA_FORM);
  const [dataErrors, setDataErrors] = useState<Record<string, string>>({});
  const [savingData, setSavingData] = useState(false);

  useEffect(() => {
    void runTypes(typeQuery).catch(() => undefined);
  }, [runTypes, typeQuery]);

  // 当字典类型列表加载完成且未选中任何项时，默认选中第一项
  useEffect(() => {
    if (typeData?.list && typeData.list.length > 0) {
      if (!selectedType || !typeData.list.some((t) => t.id === selectedType.id)) {
        const first = typeData.list[0];
        if (first) setSelectedType(first);
      }
    }
  }, [typeData, selectedType]);

  useEffect(() => {
    if (!currentType) {
      setSelectedType(null);
      return;
    }
    void runData(currentType.code).catch(() => undefined);
  }, [currentType, runData]);

  const applyTypeSearch = (): void => {
    patchTypeQuery({ page: 1, keyword: typeKeyword.trim() || undefined });
  };

  const resetTypeSearch = (): void => {
    setTypeKeyword('');
    patchTypeQuery({ page: 1, keyword: undefined });
  };

  const openTypeCreate = (): void => {
    setTypeForm(EMPTY_TYPE_FORM);
    setTypeErrors({});
    setTypeEditor({ open: true, target: null });
  };

  const openTypeEdit = (row: DictType): void => {
    setTypeForm({ name: row.name, code: row.code, remark: row.remark, status: row.status });
    setTypeErrors({});
    setTypeEditor({ open: true, target: row });
  };

  const submitType = async (): Promise<void> => {
    if (!typeEditor.open) return;
    const errs: Record<string, string> = {};
    if (!typeForm.name.trim()) errs.name = t('validation.nameRequired', { ns: 'common' });
    if (!typeEditor.target && !typeForm.code.trim()) errs.code = t('validation.codeRequired', { ns: 'common' });
    if (Object.keys(errs).length > 0) {
      setTypeErrors(errs);
      return;
    }
    setSavingType(true);
    try {
      if (typeEditor.target) {
        await updateDictType(typeEditor.target.id, {
          name: typeForm.name,
          remark: typeForm.remark,
          status: typeForm.status,
        });
        toast.success(t('dict.toast.typeSaved'));
      } else {
        await createDictType({ ...typeForm });
        toast.success(t('dict.toast.typeCreated'));
      }
      setTypeEditor({ open: false, target: null });
      void runTypes(typeQuery).catch(() => undefined);
    } catch (err) {
      handleFormError(err, setTypeErrors, t('messages.saveFailed', { ns: 'common' }));
    } finally {
      setSavingType(false);
    }
  };

  const removeType = async (row: DictType): Promise<void> => {
    const ok = await confirm({
      title: t('dict.typeConfirm.deleteTitle', { name: row.name }),
      content: t('dict.typeConfirm.deleteContent'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteDictType(row.id);
      toast.success(t('dict.toast.typeDeleted'));
      if (selectedType?.id === row.id) setSelectedType(null);
      void runTypes(typeQuery).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('messages.deleteFailed', { ns: 'common' }));
    }
  };

  const openDataCreate = (): void => {
    if (!currentType) return;
    setDataForm(EMPTY_DATA_FORM);
    setDataErrors({});
    setDataEditor({ open: true, target: null });
  };

  const openDataEdit = (row: DictData): void => {
    setDataForm({ label: row.label, value: row.value, sort: row.sort, remark: row.remark, status: row.status });
    setDataErrors({});
    setDataEditor({ open: true, target: row });
  };

  const submitData = async (): Promise<void> => {
    if (!dataEditor.open || !currentType) return;
    const errs: Record<string, string> = {};
    if (!dataForm.label.trim()) errs.label = t('dict.validation.labelRequired');
    if (!dataForm.value.trim()) errs.value = t('dict.validation.valueRequired');
    if (Object.keys(errs).length > 0) {
      setDataErrors(errs);
      return;
    }
    setSavingData(true);
    try {
      if (dataEditor.target) {
        await updateDictData(dataEditor.target.id, {
          label: dataForm.label,
          value: dataForm.value,
          sort: dataForm.sort,
          remark: dataForm.remark,
          status: dataForm.status,
        });
        toast.success(t('dict.toast.dataSaved'));
      } else {
        await createDictData({
          dictType: currentType.code,
          label: dataForm.label,
          value: dataForm.value,
          sort: dataForm.sort,
          remark: dataForm.remark,
          status: dataForm.status,
        });
        toast.success(t('dict.toast.dataCreated'));
      }
      setDataEditor({ open: false, target: null });
      void runData(currentType.code).catch(() => undefined);
    } catch (err) {
      handleFormError(err, setDataErrors, t('messages.saveFailed', { ns: 'common' }));
    } finally {
      setSavingData(false);
    }
  };

  const removeData = async (row: DictData): Promise<void> => {
    const ok = await confirm({
      title: t('dict.dataConfirm.deleteTitle', { label: row.label }),
      content: t('dict.dataConfirm.deleteContent'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteDictData(row.id);
      toast.success(t('dict.toast.dataDeleted'));
      if (currentType) void runData(currentType.code).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('messages.deleteFailed', { ns: 'common' }));
    }
  };

  const typeColumns: TableColumn<DictType>[] = [
    {
      key: 'name',
      title: t('fields.name', { ns: 'common' }),
      width: 120,
      render: (r) => (
        <span className={cn('font-medium', currentType?.id === r.id ? 'text-ink-brand' : 'text-ink')}>
          {r.name}
        </span>
      ),
    },
    {
      key: 'code',
      title: t('fields.code', { ns: 'common' }),
      width: 140,
      ellipsis: true,
      render: (r) => <span className="font-mono text-12 text-ink-2">{r.code}</span>,
    },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 76,
      align: 'center',
      render: (r) => (
        <StatusDot
          tone={r.status === 1 ? 'success' : 'neutral'}
          text={r.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })}
        />
      ),
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 100,
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
          {perm.has(PERM.DICT_UPDATE) ? (
            <Button variant="ghost" size="sm" onClick={() => openTypeEdit(r)}>
              {t('actions.edit', { ns: 'common' })}
            </Button>
          ) : null}
          {perm.has(PERM.DICT_DELETE) ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-danger/10"
              onClick={() => void removeType(r)}
            >
              {t('actions.delete', { ns: 'common' })}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const dataColumns: TableColumn<DictData>[] = [
    { key: 'label', title: t('dict.dataColumns.label'), width: 130, render: (r) => <span className="font-medium text-ink">{r.label || '—'}</span> },
    { key: 'value', title: t('dict.dataColumns.value'), dataIndex: 'value', width: 120, render: (r) => <span className="font-mono text-12 text-ink-2">{r.value}</span> },
    { key: 'sort', title: t('fields.sort', { ns: 'common' }), width: 70, align: 'center', dataIndex: 'sort' },
    { key: 'remark', title: t('fields.remark', { ns: 'common' }), ellipsis: true, render: (r) => r.remark || '—' },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 80,
      align: 'center',
      render: (r) => (
        <StatusDot
          tone={r.status === 1 ? 'success' : 'neutral'}
          text={r.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })}
        />
      ),
    },
    {
      key: 'updatedAt',
      title: t('fields.updatedAt', { ns: 'common' }),
      width: 150,
      render: (r) => <span className="text-12 text-ink-3">{formatDate(r.updatedAt)}</span>,
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 110,
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
          {perm.has(PERM.DICT_UPDATE) ? (
            <Button variant="ghost" size="sm" onClick={() => openDataEdit(r)}>
              {t('actions.edit', { ns: 'common' })}
            </Button>
          ) : null}
          {perm.has(PERM.DICT_DELETE) ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-danger/10"
              onClick={() => void removeData(r)}
            >
              {t('actions.delete', { ns: 'common' })}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageContainer
        title={t('dict.title')}
        description={t('dict.description')}
        padded={false}
        actions={
          perm.has(PERM.DICT_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={openTypeCreate}>
              {t('dict.createType')}
            </Button>
          ) : undefined
        }
      >
        <SplitPage>
          {/* 左栏：字典类型（从栏，承载表格 → wide 档） */}
          <SplitPane width="wide">
            {/* 顶栏查询，与右侧标题操作栏经 SplitToolbar 严格等高对齐 */}
            <SplitToolbar>
              <form
                className="flex flex-1 items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  applyTypeSearch();
                }}
              >
                <Input
                  value={typeKeyword}
                  onChange={(e) => setTypeKeyword(e.target.value)}
                  placeholder={t('dict.searchPlaceholder')}
                  className="flex-1"
                />
                <Button type="submit" variant="primary" size="sm" icon="search">
                  {t('actions.search', { ns: 'common' })}
                </Button>
                <Button type="button" size="sm" icon="refresh" onClick={resetTypeSearch}>
                  {t('actions.reset', { ns: 'common' })}
                </Button>
              </form>
            </SplitToolbar>

            {/* 左栏表格：列内滚动 */}
            <SplitBody>
              {typeError && !typeData ? (
                <ErrorState
                  description={typeError.message}
                  traceId={typeError.traceId}
                  onRetry={() => void runTypes(typeQuery).catch(() => undefined)}
                />
              ) : (
                <Table
                  columns={typeColumns}
                  dataSource={typeData?.list ?? []}
                  rowKey={(r) => r.id}
                  loading={typeLoading}
                  selectedRowKey={currentType?.id}
                  onRowClick={(r) => setSelectedType(r)}
                  rowClassName={(r) =>
                    currentType?.id === r.id ? 'text-ink-brand font-medium' : ''
                  }
                  footer={
                    <div className="flex justify-end">
                      <Pagination
                        page={typeData?.page ?? 1}
                        pageSize={typeData?.pageSize ?? 20}
                        total={typeData?.total ?? 0}
                        onChange={(page, pageSize) => patchTypeQuery({ page, pageSize })}
                      />
                    </div>
                  }
                />
              )}
            </SplitBody>
          </SplitPane>

          {/* 右栏：字典数据项（主区） */}
          <SplitPane>
            {currentType ? (
              <>
                {/* 顶栏标题与操作：与左侧搜索栏经 SplitToolbar 严格等高对齐 */}
                <SplitToolbar>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="text-14 font-semibold text-ink">
                      {t('dict.dataHeader', { name: currentType.name })}
                    </span>
                    <span className="rounded border border-line bg-canvas px-2 py-0.5 font-mono text-12 text-ink-2">
                      {currentType.code}
                    </span>
                    {currentType.remark ? (
                      <span className="hidden max-w-xs truncate text-12 text-ink-3 xl:inline" title={currentType.remark}>
                        {currentType.remark}
                      </span>
                    ) : null}
                  </div>
                  {perm.has(PERM.DICT_CREATE) ? (
                    <Button variant="primary" size="sm" icon="plus" onClick={openDataCreate}>
                      {t('dict.addData')}
                    </Button>
                  ) : null}
                </SplitToolbar>

                {/* 右栏表格：列内滚动 */}
                <SplitBody>
                  {dataError && !dataRows ? (
                    <ErrorState
                      description={dataError.message}
                      traceId={dataError.traceId}
                      onRetry={() => void runData(currentType.code).catch(() => undefined)}
                    />
                  ) : (
                    <Table
                      columns={dataColumns}
                      dataSource={dataRows?.items ?? []}
                      rowKey={(r) => r.id}
                      loading={dataLoading}
                      empty={
                        <EmptyState
                          title={t('dict.empty.title')}
                          description={t('dict.empty.description', { name: currentType.name })}
                          icon="book"
                        />
                      }
                    />
                  )}
                </SplitBody>
              </>
            ) : (
              <SplitBody className="flex items-center justify-center p-8">
                <EmptyState
                  title={t('dict.empty.noType.title')}
                  description={t('dict.empty.noType.description')}
                  icon="book"
                />
              </SplitBody>
            )}
          </SplitPane>
        </SplitPage>
      </PageContainer>

      {/* 新建 / 编辑类型 */}
      <Modal
        open={typeEditor.open}
        onClose={() => setTypeEditor({ open: false, target: null })}
        title={typeEditor.target ? t('dict.typeModal.editTitle', { name: typeEditor.target.name }) : t('dict.createType')}
        width="sm"
        footer={
          <>
            <Button onClick={() => setTypeEditor({ open: false, target: null })}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={savingType} onClick={() => void submitType()}>
              {t('actions.confirm', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('fields.name', { ns: 'common' })} required error={typeErrors.name}>
            <Input value={typeForm.name} onChange={(e) => setTypeForm((f) => ({ ...f, name: e.target.value }))} invalid={Boolean(typeErrors.name)} />
          </Field>
          <Field
            label={t('fields.code', { ns: 'common' })}
            required
            error={typeErrors.code}
            hint={typeEditor.target ? t('dict.typeForm.codeHintEdit') : t('dict.typeForm.codeHintCreate')}
          >
            <Input
              value={typeForm.code}
              onChange={(e) => setTypeForm((f) => ({ ...f, code: e.target.value }))}
              disabled={Boolean(typeEditor.target)}
              className="font-mono"
              invalid={Boolean(typeErrors.code)}
            />
          </Field>
          <Field label={t('fields.remark', { ns: 'common' })} className="col-span-2" error={typeErrors.remark}>
            <Input value={typeForm.remark} onChange={(e) => setTypeForm((f) => ({ ...f, remark: e.target.value }))} />
          </Field>
          <Field label={t('fields.status', { ns: 'common' })}>
            <div className="flex h-8 items-center">
              <Switch
                checked={typeForm.status === 1}
                onChange={(v) => setTypeForm((f) => ({ ...f, status: v ? 1 : 0 }))}
                label={typeForm.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })}
              />
            </div>
          </Field>
        </div>
      </Modal>

      {/* 新建 / 编辑数据项 */}
      <Modal
        open={dataEditor.open}
        onClose={() => setDataEditor({ open: false, target: null })}
        title={dataEditor.target ? t('dict.dataModal.editTitle', { label: dataEditor.target.label }) : t('dict.dataModal.createTitle', { name: currentType?.name ?? '' })}
        width="sm"
        footer={
          <>
            <Button onClick={() => setDataEditor({ open: false, target: null })}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={savingData} onClick={() => void submitData()}>
              {t('actions.confirm', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('dict.dataForm.label')} required error={dataErrors.label}>
            <Input value={dataForm.label} onChange={(e) => setDataForm((f) => ({ ...f, label: e.target.value }))} invalid={Boolean(dataErrors.label)} />
          </Field>
          <Field label={t('dict.dataForm.value')} required error={dataErrors.value} hint={t('dict.dataForm.valueHint')}>
            <Input value={dataForm.value} onChange={(e) => setDataForm((f) => ({ ...f, value: e.target.value }))} className="font-mono" invalid={Boolean(dataErrors.value)} />
          </Field>
          <Field label={t('fields.sort', { ns: 'common' })} hint={t('dict.dataForm.sortHint')}>
            <NumberInput value={dataForm.sort} onChange={(v) => setDataForm((f) => ({ ...f, sort: v ?? 0 }))} />
          </Field>
          <Field label={t('fields.status', { ns: 'common' })}>
            <div className="flex h-8 items-center">
              <Switch
                checked={dataForm.status === 1}
                onChange={(v) => setDataForm((f) => ({ ...f, status: v ? 1 : 0 }))}
                label={dataForm.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })}
              />
            </div>
          </Field>
          <Field label={t('fields.remark', { ns: 'common' })} className="col-span-2" error={dataErrors.remark}>
            <Input value={dataForm.remark} onChange={(e) => setDataForm((f) => ({ ...f, remark: e.target.value }))} />
          </Field>
        </div>
      </Modal>
    </>
  );
}
