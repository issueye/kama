/**
 * F21 资源管理（DOC-04 §3.15）：上传图片/视频/音频 + 卡片/表格双视图 + 预览 + 复制 URL + 重命名 + 删除。
 * 与大屏列表 / 模板 / 组合管理同构的页面骨架（PageHeader + SearchBar + Table/article 卡片 + Dropdown 更多 + confirm/Modal）。
 * 上传类型以后端魔数判定为准，前端只做 mime/体积预校验。
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { deleteAsset, listAssets, renameAsset, uploadAsset } from '@/api/asset';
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
  Select,
  Table,
  toast,
  type SelectOption,
  type TableColumn,
} from 'chestnut';
import { useListQuery } from '@/hooks/useListQuery';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import { PERM } from '@/types/permission';
import {
  ASSET_ACCEPT,
  ASSET_MAX_IMAGE_BYTES,
  ASSET_MAX_MEDIA_BYTES,
  formatAssetSize,
  mimeToAssetKind,
  type AssetItem,
  type AssetKind,
  type AssetListReq,
} from '@/types/asset';
import { formatDate } from '@/utils/format';

/** 资源缩略区：图片直接预览，视频/音频用图标占位（列表态不加载媒体，预览弹窗里才播放） */
function AssetCover({ row, className }: { row: AssetItem; className?: string }) {
  if (row.kind === 'image') {
    return (
      <img
        src={row.url}
        alt={row.name}
        loading="lazy"
        className={`${className ?? ''} size-full object-cover`}
        onError={(e) => {
          e.currentTarget.style.display = 'none';
        }}
      />
    );
  }
  return (
    <span className={`${className ?? ''} flex size-full items-center justify-center text-ink-3`}>
      <Icon name={row.kind === 'video' ? 'video' : 'stat'} size={30} />
    </span>
  );
}

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 12,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined / 空串表示「未筛选」
  keyword: undefined as string | undefined,
  kind: '' as AssetKind | '',
};

export default function AssetListPage() {
  const perm = usePermission();
  const { t } = useTranslation('bi');

  const KIND_OPTIONS: SelectOption[] = [
    { value: '', label: t('asset.kindAll') },
    { value: 'image', label: t('asset.kind.image') },
    { value: 'video', label: t('asset.kind.video') },
    { value: 'audio', label: t('asset.kind.audio') },
  ];

  const KIND_LABEL: Record<AssetKind, string> = {
    image: t('asset.kind.image'),
    video: t('asset.kind.video'),
    audio: t('asset.kind.audio'),
  };

  const [viewMode, setViewMode] = useState<'card' | 'table'>('card');
  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.keyword === 'string' ? query.keyword : '');
  const { data, loading, error, run } = useRequest((q: AssetListReq) => listAssets(q));

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // 预览（图片大图 / 视频播放）
  const [preview, setPreview] = useState<AssetItem | null>(null);

  // 重命名
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<AssetItem | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renaming, setRenaming] = useState(false);

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  const applySearch = (): void => {
    patchQuery({ page: 1, keyword: keyword.trim() || undefined });
  };

  const resetSearch = (): void => {
    setKeyword('');
    patchQuery({ page: 1, keyword: undefined, kind: undefined });
  };

  const pickUpload = (): void => {
    fileInputRef.current?.click();
  };

  const onFilePicked = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const kind = mimeToAssetKind(file.type);
    if (!kind) {
      toast.error(t('asset.error.unsupportedType'));
      return;
    }
    const max = kind === 'image' ? ASSET_MAX_IMAGE_BYTES : ASSET_MAX_MEDIA_BYTES;
    if (file.size > max) {
      toast.error(t('asset.error.tooLarge', { size: formatAssetSize(max) }));
      return;
    }
    setUploading(true);
    try {
      const item = await uploadAsset(file);
      toast.success(t('asset.uploaded', { name: item.name }));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('asset.error.upload'));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const copyUrl = async (row: AssetItem): Promise<void> => {
    const absolute = new URL(row.url, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(absolute);
      toast.success(t('asset.urlCopied'));
    } catch {
      toast.error(t('asset.copyFailedManual', { url: absolute }));
    }
  };

  const openRename = (row: AssetItem): void => {
    setRenameTarget(row);
    setRenameName(row.name);
    setRenameOpen(true);
  };

  const submitRename = async (): Promise<void> => {
    if (!renameTarget || !renameName.trim()) {
      toast.error(t('asset.error.nameRequired'));
      return;
    }
    setRenaming(true);
    try {
      await renameAsset(renameTarget.id, renameName.trim());
      toast.success(t('asset.renamed'));
      setRenameOpen(false);
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('asset.error.rename'));
    } finally {
      setRenaming(false);
    }
  };

  const remove = async (row: AssetItem): Promise<void> => {
    const ok = await confirm({
      title: t('asset.confirmDelete.title', { name: row.name }),
      content: t('asset.confirmDelete.content'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteAsset(row.id);
      toast.success(t('asset.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('asset.error.delete'));
    }
  };

  const rowActions = (row: AssetItem) => (
    <div className="flex items-center gap-1">
      <Button size="sm" variant="ghost" onClick={() => void copyUrl(row)}>
        {t('asset.copyUrl')}
      </Button>
      {perm.has(PERM.ASSET_UPDATE) ? (
        <Button size="sm" variant="primary" onClick={() => openRename(row)}>
          {t('asset.rename')}
        </Button>
      ) : null}
      {perm.has(PERM.ASSET_DELETE) ? (
        <Dropdown
          items={[{ key: 'delete', label: t('actions.delete', { ns: 'common' }), danger: true, onSelect: () => void remove(row) }]}
          trigger={<DropdownTrigger />}
          triggerLabel={t('asset.moreActions', { name: row.name })}
        />
      ) : null}
    </div>
  );

  const columns: TableColumn<AssetItem>[] = [
    {
      key: 'name',
      title: t('fields.name', { ns: 'common' }),
      dataIndex: 'name',
      width: 220,
      ellipsis: true,
      render: (r) => (
        <span className="flex items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded border border-line bg-canvas">
            <AssetCover row={r} />
          </span>
          <span className="truncate">{r.name}</span>
        </span>
      ),
    },
    { key: 'kind', title: t('asset.col.kind'), width: 90, render: (r) => KIND_LABEL[r.kind] ?? r.kind },
    { key: 'mimeType', title: 'MIME', dataIndex: 'mimeType', width: 130, ellipsis: true },
    { key: 'size', title: t('asset.col.size'), width: 100, render: (r) => formatAssetSize(r.size) },
    {
      key: 'url',
      title: 'URL',
      width: 220,
      ellipsis: true,
      render: (r) => (
        <button
          type="button"
          title={t('asset.clickToCopyUrl')}
          onClick={() => void copyUrl(r)}
          className="max-w-full truncate text-left font-mono text-xs text-ink-brand hover:underline"
        >
          {r.url}
        </button>
      ),
    },
    {
      key: 'createdAt',
      title: t('asset.col.uploadedAt'),
      width: 160,
      render: (r) => <span className="text-ink-2">{formatDate(r.createdAt)}</span>,
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 220,
      align: 'right',
      render: (r) => <div className="flex items-center justify-end whitespace-nowrap">{rowActions(r)}</div>,
    },
  ];

  const rows = data?.list ?? [];
  const empty = (
    <EmptyState
      title={t('asset.empty.title')}
      description={t('asset.empty.description')}
      icon="image"
    />
  );

  return (
    <>
      <PageContainer
        title={t('asset.title')}
        description={t('asset.description')}
        actions={
          <div className="flex items-center gap-2">
            {perm.has(PERM.ASSET_CREATE) ? (
              <Button variant="primary" icon="upload" loading={uploading} onClick={pickUpload}>
                {t('asset.uploadAsset')}
              </Button>
            ) : null}
            <div className="flex overflow-hidden rounded border border-line" role="group" aria-label={t('asset.viewToggle')}>
              <button
                type="button"
                aria-label={t('asset.viewCard')}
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
                aria-label={t('asset.viewTable')}
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
                className={`flex size-8 items-center justify-center border-l border-line transition-colors ${
                  viewMode === 'table' ? 'bg-brand-subtle text-ink-brand' : 'text-ink-3 hover:bg-canvas'
                }`}
              >
                <Icon name="list" size={15} />
              </button>
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-3">

      <input
        ref={fileInputRef}
        type="file"
        accept={ASSET_ACCEPT}
        className="hidden"
        onChange={(e) => void onFilePicked(e.target.files?.[0])}
      />

      <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
        <SearchField label={t('fields.name', { ns: 'common' })}>
          <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t('asset.searchNamePlaceholder')} className="w-44" />
        </SearchField>
        <SearchField label={t('asset.col.kind')}>
          <Select
            value={(query.kind ?? '') as string}
            options={KIND_OPTIONS}
            className="w-32"
            onChange={(v) => patchQuery({ page: 1, kind: (v || '') as AssetKind | '' })}
          />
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
          onRowClick={(r) => setPreview(r)}
          empty={empty}
          footer={
            <div className="flex justify-end">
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
                    aria-label={t('asset.previewAria', { name: row.name })}
                    onClick={() => setPreview(row)}
                    className="relative block w-full bg-canvas"
                    style={{ aspectRatio: '16 / 9' }}
                  >
                    <AssetCover row={row} />
                    <span className="absolute bottom-1.5 right-2 rounded-sm bg-mask px-1.5 py-0.5 text-xs text-ink-inv">
                      {KIND_LABEL[row.kind] ?? row.kind} · {formatAssetSize(row.size)}
                    </span>
                  </button>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <h3 className="truncate text-14 font-medium" title={row.name}>
                      {row.name}
                    </h3>
                    <p className="truncate font-mono text-xs text-ink-3" title={row.mimeType}>
                      {row.mimeType} · {formatDate(row.createdAt)}
                    </p>
                    <div className="mt-auto flex items-center justify-end gap-1 pt-1">{rowActions(row)}</div>
                  </div>
                </article>
              ))}
            </div>
          )}
          {data && data.total > data.pageSize ? (
            <div className="flex justify-end">
              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                onChange={(page, pageSize) => patchQuery({ page, pageSize })}
              />
            </div>
          ) : null}
        </>
      )}
        </div>
      </PageContainer>

      {/* 预览：图片大图 / 视频播放 / 音频播放 */}
      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={t('asset.previewTitle', { name: preview?.name ?? '' })}
        width="lg"
        footer={
          <>
            {preview ? (
              <Button variant="ghost" onClick={() => void copyUrl(preview)}>
                {t('asset.copyUrl')}
              </Button>
            ) : null}
            <Button onClick={() => setPreview(null)}>{t('actions.close', { ns: 'common' })}</Button>
          </>
        }
      >
        {preview ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-center overflow-hidden rounded border border-line bg-canvas">
              {preview.kind === 'image' ? (
                <img src={preview.url} alt={preview.name} className="max-h-[60vh] w-auto max-w-full object-contain" />
              ) : preview.kind === 'video' ? (
                <video src={preview.url} controls autoPlay className="max-h-[60vh] w-full" />
              ) : (
                <audio src={preview.url} controls className="my-6 w-full px-4" />
              )}
            </div>
            <p className="truncate font-mono text-xs text-ink-3">{preview.url}</p>
          </div>
        ) : null}
      </Modal>

      {/* 重命名 */}
      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t('asset.renameTitle')}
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
        <Field label={t('asset.field.name')} required>
          <Input value={renameName} onChange={(e) => setRenameName(e.target.value)} />
        </Field>
      </Modal>
    </>
  );
}
