/**
 * 产品管理：列表筛选 + 导入 / 替换注册文件 + 详情抽屉（版本 → 配额 / 功能矩阵）+ 启停 / 删除。
 * 产品 = 一份注册文件；签发端与内核都不内置任何产品定义。按钮显隐按 PERM.product:* 收敛。
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePermission } from '@aluka/admin-web';
import {
  Button,
  Drawer,
  Dropdown,
  DropdownTrigger,
  ErrorState,
  Input,
  Pagination,
  SearchBar,
  SearchField,
  Select,
  Spinner,
  Table,
  Tag,
  toast,
  confirm,
  type TableColumn,
} from 'chestnut';
import { PageHeader } from 'chestnut';
import { useRequest } from '@/hooks/useRequest';
import {
  deleteProduct,
  getProduct,
  listProducts,
  setProductStatus,
  type ProductListReq,
} from '@/api/admin';
import type { ProductDetail, ProductStatus, ProductSummary, Registry } from '@/types/admin';
import { PERM } from '@/types/permission';
import { ImportProductModal } from '@/pages/product/ImportProductModal';
import { featureLabel, formatLimit, quotaLabel, ProductStatusTag } from '@/pages/shared';

const STATUS_OPTIONS = [
  { value: 'enabled', label: '启用' },
  { value: 'disabled', label: '停用' },
];

export default function ProductPage(): ReactNode {
  const perm = usePermission();
  const [query, setQuery] = useState<ProductListReq>({ page: 1, pageSize: 20 });
  const [keyword, setKeyword] = useState('');
  const [status, setStatus] = useState('');
  const { data, loading, error, run } = useRequest((q: ProductListReq) => listProducts(q));

  const [detail, setDetail] = useState<{ open: boolean; id: number | null }>({ open: false, id: null });
  const [importOpen, setImportOpen] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<{ id: number; code: string } | null>(null);

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  const applySearch = (): void => {
    setQuery((q) => ({
      ...q,
      page: 1,
      keyword: keyword.trim() || undefined,
      status: (status || undefined) as ProductListReq['status'],
    }));
  };
  const resetSearch = (): void => {
    setKeyword('');
    setStatus('');
    setQuery((q) => ({ page: 1, pageSize: q.pageSize }));
  };

  const openDetail = useCallback((id: number) => {
    setDetail({ open: true, id });
  }, []);

  const toggleStatus = async (row: ProductSummary): Promise<void> => {
    const next: ProductStatus = row.status === 'enabled' ? 'disabled' : 'enabled';
    const ok = await confirm({
      title: next === 'disabled' ? '停用产品' : '启用产品',
      content:
        next === 'disabled'
          ? `停用后 ${row.name}（${row.code}）不能再签发新授权，也不会出现在签发下拉；已签发的授权不受影响。`
          : `启用后 ${row.name}（${row.code}）可再次签发。`,
      okText: next === 'disabled' ? '停用' : '启用',
      danger: next === 'disabled',
    });
    if (!ok) return;
    try {
      await setProductStatus(row.id, next);
      toast.success(next === 'disabled' ? '已停用' : '已启用');
      void run(query).catch(() => undefined);
    } catch {
      /* http 拦截器已 toast */
    }
  };

  const handleDelete = async (row: ProductSummary): Promise<void> => {
    const ok = await confirm({
      title: '删除产品',
      content: `确定删除产品 ${row.name}（${row.code}）？已有授权记录引用时将拒绝删除，可改为停用。`,
      okText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteProduct(row.id);
      toast.success('已删除');
      void run(query).catch(() => undefined);
    } catch {
      /* http 拦截器已 toast */
    }
  };

  const columns: TableColumn<ProductSummary>[] = useMemo(
    () => [
      {
        key: 'code',
        title: '编码',
        width: 160,
        render: (row) => (
          <button type="button" className="mono text-xs text-ink-brand hover:underline" onClick={() => openDetail(row.id)}>
            {row.code}
          </button>
        ),
      },
      { key: 'name', title: '产品名称', ellipsis: true, render: (row) => <span className="text-ink-2">{row.name}</span> },
      { key: 'version', title: '注册文件版本', width: 120, render: (row) => <span className="mono text-xs text-ink-3">{row.version || '—'}</span> },
      { key: 'editions', title: '版本', width: 70, align: 'right', render: (row) => row.editionCount },
      { key: 'quotas', title: '配额键', width: 80, align: 'right', render: (row) => row.quotaCount },
      { key: 'features', title: '功能键', width: 80, align: 'right', render: (row) => row.featureCount },
      { key: 'licenses', title: '授权数', width: 90, align: 'right', render: (row) => <span className="tabular">{row.licenseCount}</span> },
      { key: 'status', title: '状态', width: 90, render: (row) => <ProductStatusTag status={row.status} /> },
      { key: 'updatedAt', title: '更新时间', width: 160, render: (row) => <span className="tabular text-xs text-ink-3">{row.updatedAt?.slice(0, 19).replace('T', ' ')}</span> },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        width: 170,
        render: (row) => {
          // 行内：详情、替换；启停与删除进「更多」，危险项排最后（DOC-05 §9.4）
          const more: Array<{ key: string; label: string; onSelect: () => void; danger?: boolean; divider?: boolean }> = [];
          if (perm.has(PERM.PRODUCT_UPDATE)) {
            more.push({
              key: 'status',
              label: row.status === 'enabled' ? '停用' : '启用',
              onSelect: () => void toggleStatus(row),
            });
          }
          if (perm.has(PERM.PRODUCT_DELETE)) {
            more.push({ key: 'delete', label: '删除', danger: true, divider: more.length > 0, onSelect: () => void handleDelete(row) });
          }
          return (
            <div className="flex items-center justify-end gap-1 whitespace-nowrap">
              <Button variant="ghost" size="sm" onClick={() => openDetail(row.id)}>
                详情
              </Button>
              {perm.has(PERM.PRODUCT_UPDATE) ? (
                <Button variant="ghost" size="sm" onClick={() => setReplaceTarget({ id: row.id, code: row.code })}>
                  替换
                </Button>
              ) : null}
              {more.length ? <Dropdown items={more} trigger={<DropdownTrigger />} triggerLabel={`${row.name} 的更多操作`} /> : null}
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [perm, openDetail, query],
  );

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <PageHeader
        title="产品管理"
        description="导入产品注册文件，声明可签发的版本、配额与功能"
        icon="layers"
        actions={
          perm.has(PERM.PRODUCT_CREATE) ? (
            <Button variant="primary" icon="upload" onClick={() => setImportOpen(true)}>
              导入注册文件
            </Button>
          ) : null
        }
      />

      <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
        <SearchField label="关键字">
          <Input size="sm" className="w-52" placeholder="编码 / 产品名称" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        </SearchField>
        <SearchField label="状态">
          <Select size="sm" className="w-32" placeholder="全部状态" clearable options={STATUS_OPTIONS} value={status} onChange={(v) => setStatus(String(v ?? ''))} />
        </SearchField>
      </SearchBar>

      {error && !data ? (
        <ErrorState description={error.message} onRetry={() => void run(query)} />
      ) : (
        <Table
          columns={columns}
          dataSource={data?.list ?? []}
          rowKey={(row) => row.id}
          loading={loading}
          emptyText="还没有产品"
          emptyDescription="导入产品的 license-registry.json 即可开始签发"
          footer={
            data ? (
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={(page, pageSize) => setQuery((q) => ({ ...q, page, pageSize }))} />
            ) : null
          }
        />
      )}

      <ProductDetailDrawer open={detail.open} productId={detail.id} onClose={() => setDetail({ open: false, id: null })} />
      <ImportProductModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          setImportOpen(false);
          void run(query).catch(() => undefined);
        }}
      />
      {replaceTarget ? (
        <ImportProductModal
          open
          replace={replaceTarget}
          onClose={() => setReplaceTarget(null)}
          onImported={() => {
            setReplaceTarget(null);
            void run(query).catch(() => undefined);
          }}
        />
      ) : null}
    </div>
  );
}

/* ================= 详情抽屉 ================= */

function ProductDetailDrawer({ open, productId, onClose }: { open: boolean; productId: number | null; onClose: () => void }): ReactNode {
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !productId) return;
    setDetail(null);
    setError('');
    getProduct(productId)
      .then(setDetail)
      .catch((err: Error) => setError(err.message));
  }, [open, productId]);

  return (
    <Drawer open={open} onClose={onClose} title="产品详情" width={640} maskClosable={false}>
      {!detail ? (
        error ? (
          <ErrorState description={error} onRetry={() => productId && void getProduct(productId).then(setDetail)} />
        ) : (
          <div className="flex justify-center py-16">
            <Spinner size={20} label="加载详情" />
          </div>
        )
      ) : (
        <div className="flex flex-col gap-5">
          <dl className="flex flex-col gap-2.5 text-13">
            <Row label="产品编码">
              <span className="mono text-xs">{detail.code}</span>
            </Row>
            <Row label="产品名称">{detail.name}</Row>
            <Row label="注册文件版本">
              <span className="mono text-xs">{detail.version || '—'}</span>
            </Row>
            <Row label="状态">
              <ProductStatusTag status={detail.status} />
            </Row>
            <Row label="授权记录">{detail.licenseCount} 条</Row>
            {detail.remark ? <Row label="备注">{detail.remark}</Row> : null}
          </dl>

          <RegistryMatrix registry={detail.registry} />
        </div>
      )}
    </Drawer>
  );
}

/** 注册文件矩阵：每个版本一张「配额预设 + 功能预设」小表 */
function RegistryMatrix({ registry }: { registry: Registry }): ReactNode {
  const quotaKeysList = Object.keys(registry.quotaDefs).sort();
  const featureKeysList = Object.keys(registry.featureDefs).sort();
  return (
    <div className="flex flex-col gap-4">
      <section>
        <p className="mb-1.5 text-13 font-medium text-ink-2">配额键（{quotaKeysList.length}）</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          {quotaKeysList.map((k) => (
            <div key={k} className="flex items-baseline justify-between gap-2 border-b border-subtle py-1">
              <dt className="text-ink-2">{quotaLabel(registry, k)}</dt>
              <dd className="mono text-ink-3">{k}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <p className="mb-1.5 text-13 font-medium text-ink-2">功能键（{featureKeysList.length}）</p>
        <div className="flex flex-wrap gap-1.5">
          {featureKeysList.map((k) => (
            <span key={k} title={k}>
              <Tag tone="neutral" size="sm">
                {featureLabel(registry, k)}
              </Tag>
            </span>
          ))}
        </div>
      </section>
      <section>
        <p className="mb-1.5 text-13 font-medium text-ink-2">版本预设</p>
        <div className="flex flex-col gap-3">
          {Object.entries(registry.editions).map(([key, ed]) => (
            <div key={key} className="rounded border border-line px-3 py-2.5">
              <div className="mb-1.5 flex items-center gap-2">
                <span className="text-13 font-medium text-ink">{ed.name}</span>
                <code className="mono text-xs text-ink-3">{key}</code>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs md:grid-cols-3">
                {quotaKeysList.map((k) => (
                  <div key={k} className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-ink-3" title={quotaLabel(registry, k)}>
                      {registry.quotaDefs[k]?.label ?? k}
                    </span>
                    <span className="mono tabular text-ink-2">{formatLimit(ed.quotas[k] ?? 0)}</span>
                  </div>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-ink-3">
                功能：{ed.features.length ? ed.features.map((f) => featureLabel(registry, f)).join('、') : '无'}
              </p>
            </div>
          ))}
        </div>
      </section>
      {registry.quotaResources?.length ? (
        <section>
          <p className="mb-1.5 text-13 font-medium text-ink-2">受配额限制的创建接口（{registry.quotaResources.length}）</p>
          <ul className="flex flex-col gap-0.5 text-xs">
            {registry.quotaResources.map((r, i) => (
              <li key={i} className="flex items-baseline gap-2">
                <code className="mono text-ink-2">{r.pathPattern}</code>
                <span className="text-ink-3">→ {quotaLabel(registry, r.quotaKey)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-start gap-3">
      <dt className="shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0 break-all text-ink">{children}</dd>
    </div>
  );
}
