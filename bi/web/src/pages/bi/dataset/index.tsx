/**
 * F07a 数据集列表（DOC-04 §3.6）：列表筛选 + 新建（跳编辑页）+ 编辑入口 + 启停 + 删除。
 * 取数与预览在编辑页完成，本页保持信息密度优先。
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { deleteDataset, listDatasets, updateDataset } from '@/api/dataset';
import { listDatasourceOptions } from '@/api/datasource';
import { PageContainer } from 'chestnut';
import { SearchBar, SearchField } from 'chestnut';
import { StatusDot } from 'chestnut';
import {
  Button,
  confirm,
  EmptyState,
  ErrorState,
  Input,
  Pagination,
  Select,
  Switch,
  Table,
  toast,
  type TableColumn,
} from 'chestnut';
import { QuotaHint } from '@/components/biz/QuotaHint';
import { useListQuery } from '@/hooks/useListQuery';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import { ERR } from '@/types/common';
import { PERM } from '@/types/permission';
import type { Dataset, DatasetListReq, DatasetSaveReq } from '@/types/dataset';
import { formatDate } from '@/utils/format';

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 20,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  name: undefined as string | undefined,
  datasourceId: undefined as number | undefined,
};

export default function DatasetPage() {
  const perm = usePermission();
  const navigate = useNavigate();
  const { t } = useTranslation('bi');
  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.name === 'string' ? query.name : '');
  const [dsFilter, setDsFilter] = useState<string>(query.datasourceId === undefined ? '' : String(query.datasourceId));
  const { data, loading, error, run } = useRequest((q: DatasetListReq) => listDatasets(q));
  const { data: dsData, run: loadDsOptions } = useRequest(() => listDatasourceOptions());
  const dsOptions = dsData ?? [];

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);
  useEffect(() => {
    void loadDsOptions().catch(() => undefined);
  }, [loadDsOptions]);

  const applySearch = (): void => {
    patchQuery({
      page: 1,
      name: keyword.trim() || undefined,
      datasourceId: dsFilter ? Number(dsFilter) : undefined,
    });
  };

  const resetSearch = (): void => {
    setKeyword('');
    setDsFilter('');
    patchQuery({ page: 1, name: undefined, datasourceId: undefined });
  };

  const removeRow = async (row: Dataset): Promise<void> => {
    const ok = await confirm({
      title: t('dataset.confirmDelete.title', { name: row.name }),
      content: t('dataset.confirmDelete.content'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteDataset(row.id);
      toast.success(t('dataset.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      if (err instanceof ApiError && err.code === ERR.DS_REFERENCED) {
        const ref = (err.data as { refCount?: number } | undefined)?.refCount;
        toast.error(t('dataset.error.referenced', { count: ref ?? t('dataset.refUnknown') }), { duration: 6000 });
      } else {
        toast.error(err instanceof ApiError ? err.message : t('dataset.error.delete'));
      }
    }
  };

  /** 启停走保存接口的全量语义（DOC-04 §3.6 #35）：从行数据重建保存体，仅翻转 status */
  const toggleStatus = async (row: Dataset, next: boolean): Promise<void> => {
    const payload: DatasetSaveReq = {
      name: row.name,
      datasourceId: row.datasourceId,
      remark: row.remark,
      sqlText: row.sqlText,
      params: row.params,
      status: next ? 1 : 0,
    };
    try {
      await updateDataset(row.id, payload);
      toast.success(next ? t('dataset.enabled') : t('dataset.disabled'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('dataset.error.operation'));
    }
  };

  const columns: TableColumn<Dataset>[] = [
    { key: 'name', title: t('fields.name', { ns: 'common' }), dataIndex: 'name', width: 200, ellipsis: true },
    {
      key: 'datasource',
      title: t('dataset.col.datasource'),
      width: 180,
      ellipsis: true,
      render: (r) => (
        <span className="text-ink-2">
          {r.datasourceName}
          <span className="ml-1.5 text-ink-3">{r.datasourceType}</span>
        </span>
      ),
    },
    {
      key: 'sqlText',
      title: 'SQL',
      ellipsis: true,
      render: (r) => <span className="font-mono text-13 text-ink-2">{r.sqlText}</span>,
    },
    {
      key: 'params',
      title: t('dataset.col.params'),
      width: 80,
      align: 'right',
      render: (r) => (r.params.length > 0 ? t('dataset.paramCount', { count: r.params.length }) : '—'),
    },
    {
      key: 'fields',
      title: t('dataset.col.fields'),
      width: 80,
      align: 'right',
      render: (r) => (r.fields.length > 0 ? t('dataset.fieldCount', { count: r.fields.length }) : '—'),
    },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 90,
      align: 'center',
      render: (r) =>
        perm.has(PERM.DATASET_UPDATE) ? (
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
      width: 130,
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1 whitespace-nowrap">
          <Button variant="ghost" size="sm" onClick={() => navigate(`/bi/dataset/${r.id}`)}>
            {t('actions.edit', { ns: 'common' })}
          </Button>
          {perm.has(PERM.DATASET_DELETE) ? (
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

  return (
    <PageContainer
      title={t('dataset.title')}
      actions={
        perm.has(PERM.DATASET_CREATE) ? (
          <Button variant="primary" icon="plus" onClick={() => navigate('/bi/dataset/new')}>
            {t('dataset.createDataset')}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
          <SearchField label={t('fields.name', { ns: 'common' })}>
            <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t('dataset.searchNamePlaceholder')} className="w-44" />
          </SearchField>
          <SearchField label={t('dataset.col.datasource')}>
            <Select
              options={dsOptions.map((o) => ({ value: String(o.id), label: o.name }))}
              value={dsFilter}
              onChange={(v) => setDsFilter(v)}
              className="w-44"
            />
          </SearchField>
        </SearchBar>

        {error && !data ? (
          <ErrorState description={error.message} traceId={error.traceId} onRetry={() => void run(query).catch(() => undefined)} />
        ) : (
          <Table
            columns={columns}
            dataSource={data?.list ?? []}
            rowKey={(r) => r.id}
            loading={loading}
            onRowClick={(r) => navigate(`/bi/dataset/${r.id}`)}
            empty={
              <EmptyState
                title={t('dataset.empty.title')}
                description={t('dataset.empty.description')}
                icon="dataset"
                action={
                  perm.has(PERM.DATASET_CREATE) ? (
                    <Button variant="primary" size="sm" icon="plus" onClick={() => navigate('/bi/dataset/new')}>
                      {t('dataset.createDataset')}
                    </Button>
                  ) : undefined
                }
              />
            }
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
  );
}
