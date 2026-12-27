/**
 * F19 模板管理（DOC-04 §3.13）：卡片 / 表格双视图 + 预览 + 用模板新建大屏 + 删除。
 * 与大屏列表同构的页面骨架（PageHeader + SearchBar + Table/article 卡片 + Dropdown 更多 + confirm/Modal）。
 * 用模板建屏走 #63（新 code、draft、组件重建）；从大屏另存为模板（#62）的入口在大屏列表页。
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { createScreenFromTemplate, deleteTemplate, getTemplate, listTemplates } from '@/api/template';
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
import type { TemplateListItem, TemplateListReq } from '@/types/template';
import { templateWidgetsToRuntime } from '@/types/template';
import { WidgetRenderer } from '@/widgets/render/WidgetRenderer';
import { formatDate } from '@/utils/format';

/** 预览弹窗内画布渲染宽度（逻辑像素），按模板宽等比缩放 */
const PREVIEW_RENDER_W = 900;

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 12,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  keyword: undefined as string | undefined,
};

export default function TemplateListPage() {
  const perm = usePermission();
  const navigate = useNavigate();
  const { t } = useTranslation('bi');

  const THEME_TEXT: Record<string, string> = { dark: t('template.theme.dark'), light: t('template.theme.light') };

  const [viewMode, setViewMode] = useState<'card' | 'table'>('card');
  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.keyword === 'string' ? query.keyword : '');
  const { data, loading, error, run } = useRequest((q: TemplateListReq) => listTemplates(q));

  // 预览（#59）：真实组件只读渲染，按画布比例缩放铺满弹窗
  const [preview, setPreview] = useState<TemplateListItem | null>(null);
  const [previewWidgets, setPreviewWidgets] = useState<ReturnType<typeof templateWidgetsToRuntime>>([]);
  const [previewLoading, setPreviewLoading] = useState(false);

  // 用模板建屏（#63）
  const [useOpen, setUseOpen] = useState(false);
  const [useTemplate, setUseTemplate] = useState<TemplateListItem | null>(null);
  const [useName, setUseName] = useState('');
  const [using, setUsing] = useState(false);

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

  const openPreview = async (row: TemplateListItem): Promise<void> => {
    setPreview(row);
    setPreviewWidgets([]);
    setPreviewLoading(true);
    try {
      const detail = await getTemplate(row.id);
      setPreviewWidgets(templateWidgetsToRuntime(detail.widgets));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('template.error.load'));
    } finally {
      setPreviewLoading(false);
    }
  };

  const openUse = (row: TemplateListItem): void => {
    setUseTemplate(row);
    setUseName(t('template.newNameDefault', { name: row.name }));
    setUseOpen(true);
  };

  const submitUse = async (): Promise<void> => {
    if (!useTemplate || !useName.trim()) {
      toast.error(t('template.error.nameRequired'));
      return;
    }
    setUsing(true);
    try {
      const created = await createScreenFromTemplate(useTemplate.id, { name: useName.trim() });
      toast.success(t('template.created', { name: created.name }));
      setUseOpen(false);
      if (perm.has(PERM.SCREEN_DESIGN)) navigate(`/bi/screen/${created.id}/design`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('template.error.create'));
    } finally {
      setUsing(false);
    }
  };

  const remove = async (row: TemplateListItem): Promise<void> => {
    const ok = await confirm({
      title: t('template.confirmDelete.title', { name: row.name }),
      content: t('template.confirmDelete.content'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteTemplate(row.id);
      toast.success(t('template.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('template.error.delete'));
    }
  };

  const rowActions = (row: TemplateListItem) => (
    <div className="flex items-center gap-1">
      {perm.has(PERM.TEMPLATE_USE) ? (
        <Button size="sm" variant="primary" onClick={() => openUse(row)}>
          {t('template.createScreen')}
        </Button>
      ) : null}
      <Button size="sm" variant="ghost" onClick={() => void openPreview(row)}>
        {t('actions.preview', { ns: 'common' })}
      </Button>
      {perm.has(PERM.TEMPLATE_DELETE) ? (
        <Dropdown
          items={[{ key: 'delete', label: t('actions.delete', { ns: 'common' }), danger: true, onSelect: () => void remove(row) }]}
          trigger={<DropdownTrigger />}
          triggerLabel={t('template.moreActions', { name: row.name })}
        />
      ) : null}
    </div>
  );

  const columns: TableColumn<TemplateListItem>[] = [
    { key: 'name', title: t('fields.name', { ns: 'common' }), dataIndex: 'name', width: 200, ellipsis: true },
    { key: 'category', title: t('fields.category', { ns: 'common' }), width: 110, render: (r) => r.category || '—' },
    { key: 'theme', title: t('template.col.theme'), width: 80, render: (r) => THEME_TEXT[r.theme] ?? r.theme },
    { key: 'size', title: t('template.col.canvas'), width: 110, render: (r) => `${r.width} × ${r.height}` },
    { key: 'widgetCount', title: t('template.col.widgets'), dataIndex: 'widgetCount', width: 80, align: 'right' },
    {
      key: 'updatedAt',
      title: t('fields.updatedAt', { ns: 'common' }),
      width: 160,
      render: (r) => <span className="text-ink-2">{formatDate(r.updatedAt)}</span>,
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 180,
      align: 'right',
      render: (r) => <div className="flex items-center justify-end whitespace-nowrap">{rowActions(r)}</div>,
    },
  ];

  const rows = data?.list ?? [];
  const empty = (
    <EmptyState
      title={t('template.empty.title')}
      description={t('template.empty.description')}
      icon="template"
    />
  );

  return (
    <>
      <PageContainer
        title={t('template.title')}
        description={t('template.description')}
        actions={
          <div className="flex overflow-hidden rounded border border-line" role="group" aria-label={t('template.viewToggle')}>
            <button
              type="button"
              aria-label={t('template.viewCard')}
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
              aria-label={t('template.viewTable')}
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
          <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t('template.searchNamePlaceholder')} className="w-44" />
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
                    aria-label={t('template.previewAria', { name: row.name })}
                    onClick={() => void openPreview(row)}
                    className="relative block w-full"
                    style={{ aspectRatio: `${row.width} / ${Math.min(row.height, row.width * 0.5625)}` }}
                  >
                    <span className="absolute inset-0" style={{ background: row.bgColor || '#0b1a33' }} aria-hidden />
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
                      <span className="absolute inset-0 flex items-center justify-center text-on-solid/40">
                        <Icon name="template" size={30} />
                      </span>
                    )}
                    <span className="absolute bottom-1.5 right-2 text-xs text-on-solid/80">
                      {row.width} × {row.height}
                    </span>
                  </button>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-14 font-medium">{row.name}</h3>
                      <span className="shrink-0 text-xs text-ink-3">{THEME_TEXT[row.theme] ?? row.theme}</span>
                    </div>
                    <p className="text-xs text-ink-3">
                      {t('template.cardMeta', { category: row.category || t('template.uncategorized'), count: row.widgetCount, time: formatDate(row.updatedAt) })}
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

      {/* 模板预览：真实组件只读渲染 */}
      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={t('template.previewTitle', { name: preview?.name ?? '' })}
        width="xl"
        footer={
          <>
            {preview && perm.has(PERM.TEMPLATE_USE) ? (
              <Button
                variant="primary"
                onClick={() => {
                  const row = preview;
                  setPreview(null);
                  openUse(row);
                }}
              >
                {t('template.useThisTemplate')}
              </Button>
            ) : null}
            <Button onClick={() => setPreview(null)}>{t('actions.close', { ns: 'common' })}</Button>
          </>
        }
      >
        {preview &&
          (() => {
            const scale = PREVIEW_RENDER_W / preview.width;
            return (
              <div
                className="relative w-full overflow-hidden rounded border border-line"
                style={{ background: preview.bgColor || '#0b1a33', height: preview.height * scale }}
              >
                {previewLoading ? (
                  <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-3">{t('state.loading', { ns: 'common' })}</div>
                ) : (
                  <div
                    className="absolute left-0 top-0 origin-top-left"
                    /* 预览即大屏内容态：挂作用域让 widgets 的 --screen-* token 生效 */
                    data-screen-theme={preview.theme}
                    style={{ width: preview.width, height: preview.height, transform: `scale(${scale})` }}
                  >
                    {previewWidgets
                      .filter((w) => !w.hidden && w.option?.visible !== false)
                      .map((w) => (
                        <div key={w.id} className="absolute" style={{ left: w.x, top: w.y, width: w.w, height: w.h }}>
                          <WidgetRenderer widget={w} theme={preview.theme} />
                        </div>
                      ))}
                  </div>
                )}
              </div>
            );
          })()}
      </Modal>

      {/* 用模板新建大屏（#63） */}
      <Modal
        open={useOpen}
        onClose={() => setUseOpen(false)}
        title={t('template.useTemplateTitle')}
        width="md"
        footer={
          <>
            <Button onClick={() => setUseOpen(false)}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={using} onClick={() => void submitUse()}>
              {t('template.createAndDesign')}
            </Button>
          </>
        }
      >
        <Field label={t('template.field.newName')} required>
          <Input value={useName} onChange={(e) => setUseName(e.target.value)} placeholder={t('template.newNamePlaceholder')} />
        </Field>
      </Modal>
    </>
  );
}
