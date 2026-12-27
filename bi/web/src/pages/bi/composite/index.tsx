/**
 * F20 组合管理（DOC-04 §3.14）：卡片 / 表格双视图 + 预览 + 重命名 + 删除。
 * 与大屏列表 / 模板管理同构的页面骨架（PageHeader + SearchBar + Table/article 卡片 + Dropdown 更多 + confirm/Modal）。
 * 组合拖入画布在设计器物料面板完成，本页只做管理（#68 详情 / #69 修改 / #70 删除）。
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { deleteComposite, getComposite, listComposites, updateComposite } from '@/api/composite';
import { PageContainer } from 'chestnut';
import { Icon } from 'chestnut';
import { SearchBar, SearchField } from 'chestnut';
import {
  Button,
  confirm,
  Dropdown,
  DropdownTrigger,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  Pagination,
  Table,
  toast,
  type TableColumn,
} from 'chestnut';
import { QuotaHint } from '@/components/biz/QuotaHint';
import { useListQuery } from '@/hooks/useListQuery';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import { PERM } from '@/types/permission';
import type { CompositeDetail, CompositeListItem, CompositeListReq } from '@/types/composite';
import { compositeToRuntime } from '@/types/composite';
import { WidgetRenderer } from '@/widgets/render/WidgetRenderer';
import { formatDate } from '@/utils/format';

/** 预览弹窗内组合渲染宽度（逻辑像素），按包围盒宽等比缩放 */
const PREVIEW_RENDER_W = 640;

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 12,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  keyword: undefined as string | undefined,
};

export default function CompositeListPage() {
  const perm = usePermission();
  const { t } = useTranslation('bi');
  const [viewMode, setViewMode] = useState<'card' | 'table'>('card');
  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.keyword === 'string' ? query.keyword : '');
  const { data, loading, error, run } = useRequest((q: CompositeListReq) => listComposites(q));

  // 预览（#68）：相对坐标组件只读渲染
  const [preview, setPreview] = useState<CompositeDetail | null>(null);

  // 重命名 / 改类（#69）
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<CompositeListItem | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renameCategory, setRenameCategory] = useState('');
  const [renaming, setRenaming] = useState(false);

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  const applySearch = (): void => {
    patchQuery({ page: 1, keyword: keyword.trim() || undefined });
  };

  const resetSearch = (): void => {
    setKeyword('');
    patchQuery({ page: 1, keyword: undefined });
  };

  const openPreview = async (row: CompositeListItem): Promise<void> => {
    try {
      const detail = await getComposite(row.id);
      setPreview(detail);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('composite.error.load'));
    }
  };

  const openRename = (row: CompositeListItem): void => {
    setRenameTarget(row);
    setRenameName(row.name);
    setRenameCategory(row.category);
    setRenameOpen(true);
  };

  const submitRename = async (): Promise<void> => {
    if (!renameTarget || !renameName.trim()) {
      toast.error(t('composite.error.nameRequired'));
      return;
    }
    setRenaming(true);
    try {
      await updateComposite(renameTarget.id, {
        name: renameName.trim(),
        category: renameCategory,
        thumb: renameTarget.thumb,
        remark: renameTarget.remark,
      });
      toast.success(t('composite.updated'));
      setRenameOpen(false);
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('composite.error.save'));
    } finally {
      setRenaming(false);
    }
  };

  const remove = async (row: CompositeListItem): Promise<void> => {
    const ok = await confirm({
      title: t('composite.confirmDelete.title', { name: row.name }),
      content: t('composite.confirmDelete.content'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteComposite(row.id);
      toast.success(t('composite.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('composite.error.delete'));
    }
  };

  const rowActions = (row: CompositeListItem) => (
    <div className="flex items-center gap-1">
      {perm.has(PERM.COMPOSITE_UPDATE) ? (
        <Button size="sm" variant="primary" onClick={() => openRename(row)}>
          {t('composite.rename')}
        </Button>
      ) : null}
      <Button size="sm" variant="ghost" onClick={() => void openPreview(row)}>
        {t('actions.preview', { ns: 'common' })}
      </Button>
      {perm.has(PERM.COMPOSITE_DELETE) ? (
        <Dropdown
          items={[{ key: 'delete', label: t('actions.delete', { ns: 'common' }), danger: true, onSelect: () => void remove(row) }]}
          trigger={<DropdownTrigger />}
          triggerLabel={t('composite.moreActions', { name: row.name })}
        />
      ) : null}
    </div>
  );

  const columns: TableColumn<CompositeListItem>[] = [
    { key: 'name', title: t('fields.name', { ns: 'common' }), dataIndex: 'name', width: 200, ellipsis: true },
    { key: 'category', title: t('fields.category', { ns: 'common' }), width: 110, render: (r) => r.category || '—' },
    { key: 'size', title: t('composite.col.bbox'), width: 110, render: (r) => `${r.width} × ${r.height}` },
    { key: 'widgetCount', title: t('composite.col.widgets'), dataIndex: 'widgetCount', width: 80, align: 'right' },
    {
      key: 'updatedAt',
      title: t('fields.updatedAt', { ns: 'common' }),
      width: 160,
      render: (r) => <span className="text-ink-2">{formatDate(r.updatedAt)}</span>,
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 190,
      align: 'right',
      render: (r) => <div className="flex items-center justify-end whitespace-nowrap">{rowActions(r)}</div>,
    },
  ];

  const rows = data?.list ?? [];
  const empty = (
    <EmptyState
      title={t('composite.empty.title')}
      description={t('composite.empty.description')}
      icon="layers"
    />
  );
  const previewWidgets = preview ? compositeToRuntime(preview.widgets, { x: 0, y: 0 }) : [];

  return (
    <>
      <PageContainer
        title={t('composite.title')}
        description={t('composite.description')}
        actions={
          <div className="flex overflow-hidden rounded border border-line" role="group" aria-label={t('composite.viewToggle')}>
            <button
              type="button"
              aria-label={t('composite.viewCard')}
              aria-pressed={viewMode === 'card'}
              onClick={() => setViewMode('card')}
              className={`flex size-8 items-center justify-center transition-colors ${
                viewMode === 'card' ? 'bg-brand-subtle text-ink-brand' : 'text-ink-3 hover:bg-canvas'
              }`}
            >
              <Icon name="dashboard" size={15} />
            </button>
            <button
              type="button"
              aria-label={t('composite.viewTable')}
              aria-pressed={viewMode === 'table'}
              onClick={() => setViewMode('table')}
              className={`flex size-8 items-center justify-center border-l border-line transition-colors ${
                viewMode === 'table' ? 'bg-brand-subtle text-ink-brand' : 'text-ink-3 hover:bg-canvas'
              }`}
            >
              <Icon name="list" size={15} />
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">

      <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
        <SearchField label={t('fields.name', { ns: 'common' })}>
          <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t('composite.searchNamePlaceholder')} className="w-44" />
        </SearchField>
      </SearchBar>

      {error && !data ? (
        <ErrorState description={error.message} traceId={error.traceId} onRetry={() => void run(query).catch(() => undefined)} />
      ) : viewMode === 'table' ? (
        <Table
          columns={columns}
          dataSource={rows}
          rowKey={(r) => r.id}
          loading={loading}
          onRowClick={(r) => void openPreview(r)}
          empty={empty}
          footer={
            <div className="flex items-center justify-end">
              <QuotaHint limit={data?.quotaLimit} className="mr-auto" />
              <Pagination
                page={data?.page ?? 1}
                pageSize={data?.pageSize ?? 12}
                total={data?.total ?? 0}
                onChange={(page, pageSize) => patchQuery({ page, pageSize })}
              />
            </div>
          }
        />
      ) : (
        <>
          {rows.length === 0 && !loading ? (
            <div className="rounded-lg border border-line bg-surface py-10">{empty}</div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {rows.map((row) => (
                <article
                  key={row.id}
                  className="group flex flex-col overflow-hidden rounded-lg border border-line bg-surface transition-colors hover:border-brand/50"
                >
                  <button
                    type="button"
                    aria-label={t('composite.previewAria', { name: row.name })}
                    onClick={() => void openPreview(row)}
                    className="relative block w-full bg-canvas"
                    style={{ aspectRatio: `${row.width} / ${Math.max(row.height, 40)}`, minHeight: 120 }}
                  >
                    {row.thumb ? (
                      <img
                        src={row.thumb}
                        alt=""
                        loading="lazy"
                        className="absolute inset-0 size-full object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center text-ink-3">
                        <Icon name="layers" size={30} />
                      </span>
                    )}
                    <span className="absolute bottom-1.5 right-2 text-xs text-ink-3">
                      {row.width} × {row.height}
                    </span>
                  </button>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <h3 className="truncate text-14 font-medium">{row.name}</h3>
                    <p className="text-xs text-ink-3">
                      {t('composite.cardMeta', { category: row.category || t('composite.uncategorized'), count: row.widgetCount, time: formatDate(row.updatedAt) })}
                    </p>
                    <div className="mt-auto flex items-center justify-end gap-1 pt-1">{rowActions(row)}</div>
                  </div>
                </article>
              ))}
            </div>
          )}
          {/* 被裁剪过就一定提示：此时可能压根没有分页器（库内条数 ≤ pageSize） */}
          {data && (data.total > data.pageSize || Boolean(data.quotaLimit)) ? (
            <div className="flex items-center justify-end">
              <QuotaHint limit={data.quotaLimit} className="mr-auto" />
              {data.total > data.pageSize ? (
                <Pagination
                  page={data.page}
                  pageSize={data.pageSize}
                  total={data.total}
                  onChange={(page, pageSize) => patchQuery({ page, pageSize })}
                />
              ) : null}
            </div>
          ) : null}
        </>
      )}
        </div>
      </PageContainer>

      {/* 组合预览：相对坐标组件只读渲染 */}
      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={t('composite.previewTitle', { name: preview?.name ?? '' })}
        width="lg"
        footer={<Button onClick={() => setPreview(null)}>{t('actions.close', { ns: 'common' })}</Button>}
      >
        {preview &&
          (() => {
            const bw = Math.max(preview.width, 1);
            const bh = Math.max(preview.height, 1);
            const scale = Math.min(PREVIEW_RENDER_W / bw, 1);
            return (
              <div
                className="relative w-full overflow-hidden rounded border border-line bg-canvas"
                style={{ height: bh * scale }}
              >
                <div
                  className="absolute left-0 top-0 origin-top-left"
                  /* 预览即大屏内容态：挂作用域让 widgets 的 --screen-* token 生效 */
                  data-screen-theme="dark"
                  style={{ width: bw, height: bh, transform: `scale(${scale})` }}
                >
                  {previewWidgets
                    .filter((w) => !w.hidden && w.option?.visible !== false)
                    .map((w) => (
                      <div key={w.id} className="absolute" style={{ left: w.x, top: w.y, width: w.w, height: w.h }}>
                        <WidgetRenderer widget={w} theme="dark" />
                      </div>
                    ))}
                </div>
              </div>
            );
          })()}
      </Modal>

      {/* 重命名 / 改类（#69） */}
      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t('composite.editTitle')}
        width="md"
        footer={
          <>
            <Button onClick={() => setRenameOpen(false)}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={renaming} onClick={() => void submitRename()}>
              {t('actions.save', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('composite.field.name')} required className="col-span-2">
            <Input value={renameName} onChange={(e) => setRenameName(e.target.value)} />
          </Field>
          <Field label={t('fields.category', { ns: 'common' })} className="col-span-2">
            <Input value={renameCategory} onChange={(e) => setRenameCategory(e.target.value)} placeholder={t('composite.categoryPlaceholder')} />
          </Field>
        </div>
      </Modal>
    </>
  );
}
