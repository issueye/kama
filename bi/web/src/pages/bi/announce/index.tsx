/**
 * F22 公告管理（DOC-04 §3.16）：面向大屏投放页的滚动通知条。
 * 管理端发布 / 修改 / 停用后，投放页经 30s 轮询自动生效，无需刷新大屏。
 * 页面骨架与大屏列表 / 模板 / 组合管理同构（PageHeader + SearchBar + Table + Modal/confirm）。
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import {
  createAnnouncement,
  deleteAnnouncement,
  listAnnouncements,
  updateAnnouncement,
  updateAnnouncementStatus,
} from '@/api/announcement';
import { listScreens } from '@/api/screen';
import { PageContainer } from 'chestnut';
import { Icon } from 'chestnut';
import { SearchBar, SearchField } from 'chestnut';
import {
  Button,
  ColorInput,
  confirm,
  DatePicker,
  Dropdown,
  DropdownTrigger,
  EmptyState,
  ErrorState,
  Field,
  formatDateTime,
  Input,
  Modal,
  NumberInput,
  Pagination,
  parseDateTime,
  Radio,
  Select,
  Switch,
  Table,
  Textarea,
  toast,
  type SelectOption,
  type TableColumn,
} from 'chestnut';
import { QuotaHint } from '@/components/biz/QuotaHint';
import { useListQuery } from '@/hooks/useListQuery';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import { PERM } from '@/types/permission';
import {
  ANNOUNCE_FONT_MAX,
  ANNOUNCE_FONT_MIN,
  ANNOUNCE_SPEED_MAX,
  ANNOUNCE_SPEED_MIN,
  type AnnouncePosition,
  type AnnounceScope,
  type AnnouncementItem,
  type AnnouncementListReq,
  type AnnouncementPayload,
} from '@/types/announcement';
import { formatDate } from '@/utils/format';

/** 编辑表单内的生效时间用「选择器值」形态 'YYYY-MM-DD HH:mm'（RFC3339 之外的中转格式） */
interface EditForm {
  title: string;
  content: string;
  scope: AnnounceScope;
  screenIds: number[];
  position: AnnouncePosition;
  bgColor: string;
  textColor: string;
  fontSize: number;
  speed: number;
  sort: number;
  startLocal: string;
  endLocal: string;
}

const EMPTY_FORM: EditForm = {
  title: '',
  content: '',
  scope: 'all',
  screenIds: [],
  position: 'top',
  bgColor: '#12325E',
  textColor: '#E6EDF7',
  fontSize: 14,
  speed: 20,
  sort: 0,
  startLocal: '',
  endLocal: '',
};

/** 后端 RFC3339（UTC）→ DatePicker 值 'YYYY-MM-DD HH:mm'（本地时区展示，复用组件库格式化） */
function toPickerValue(value: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : formatDateTime(d);
}

/** DatePicker 值 'YYYY-MM-DD HH:mm' → 后端 RFC3339（UTC），复用组件库解析 */
function pickerToRfc3339(local: string): string | null {
  const d = parseDateTime(local);
  return d ? d.toISOString() : null;
}

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 15,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  keyword: undefined as string | undefined,
  status: undefined as number | '' | undefined,
};

export default function AnnouncePage() {
  const perm = usePermission();
  const { t } = useTranslation('bi');

  const STATUS_OPTIONS: SelectOption[] = [
    { value: '', label: t('announce.statusAll') },
    { value: '1', label: t('state.enabled', { ns: 'common' }) },
    { value: '0', label: t('announce.statusDisabled') },
  ];

  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.keyword === 'string' ? query.keyword : '');
  const { data, loading, error, run } = useRequest((q: AnnouncementListReq) => listAnnouncements(q));

  const [editOpen, setEditOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AnnouncementItem | null>(null);
  const [form, setForm] = useState<EditForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState<number | null>(null);

  // 指定大屏范围：弹窗打开且切到 specified 时拉取一次大屏清单
  const [screenOptions, setScreenOptions] = useState<{ id: number; name: string }[]>([]);
  const [screenOptionsLoaded, setScreenOptionsLoaded] = useState(false);

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  useEffect(() => {
    if (!editOpen || screenOptionsLoaded) return;
    listScreens({ page: 1, pageSize: 200 })
      .then((page) => {
        setScreenOptions(page.list.map((s) => ({ id: s.id, name: s.name })));
        setScreenOptionsLoaded(true);
      })
      .catch(() => toast.error(t('announce.error.loadScreens')));
  }, [editOpen, screenOptionsLoaded]);

  const applySearch = (): void => {
    patchQuery({ page: 1, keyword: keyword.trim() || undefined });
  };

  const resetSearch = (): void => {
    setKeyword('');
    patchQuery({ page: 1, keyword: undefined, status: undefined });
  };

  const patchForm = (patch: Partial<EditForm>): void => {
    setForm((f) => ({ ...f, ...patch }));
  };

  const openCreate = (): void => {
    setEditTarget(null);
    setForm(EMPTY_FORM);
    setScreenOptionsLoaded(false);
    setEditOpen(true);
  };

  const openEdit = (row: AnnouncementItem): void => {
    setEditTarget(row);
    setForm({
      title: row.title,
      content: row.content,
      scope: row.scope,
      screenIds: row.screenIds ?? [],
      position: row.position,
      bgColor: row.bgColor,
      textColor: row.textColor,
      fontSize: row.fontSize,
      speed: row.speed,
      sort: row.sort,
      startLocal: toPickerValue(row.startAt),
      endLocal: toPickerValue(row.endAt),
    });
    setScreenOptionsLoaded(false);
    setEditOpen(true);
  };

  const buildPayload = (): AnnouncementPayload | null => {
    if (!form.title.trim()) {
      toast.error(t('announce.error.titleRequired'));
      return null;
    }
    if (!form.content.trim()) {
      toast.error(t('announce.error.contentRequired'));
      return null;
    }
    if (form.scope === 'specified' && form.screenIds.length === 0) {
      toast.error(t('announce.error.screenRequired'));
      return null;
    }
    const startAt = pickerToRfc3339(form.startLocal);
    const endAt = pickerToRfc3339(form.endLocal);
    if (startAt && endAt && new Date(endAt) < new Date(startAt)) {
      toast.error(t('announce.error.timeRange'));
      return null;
    }
    return {
      title: form.title.trim(),
      content: form.content.trim(),
      scope: form.scope,
      screenIds: form.scope === 'specified' ? form.screenIds : [],
      bgColor: form.bgColor,
      textColor: form.textColor,
      fontSize: form.fontSize,
      speed: form.speed,
      position: form.position,
      sort: form.sort,
      startAt,
      endAt,
    };
  };

  const submitEdit = async (): Promise<void> => {
    const payload = buildPayload();
    if (!payload) return;
    setSaving(true);
    try {
      if (editTarget) {
        await updateAnnouncement(editTarget.id, payload);
        toast.success(t('announce.updated'));
      } else {
        await createAnnouncement(payload);
        toast.success(t('announce.published'));
      }
      setEditOpen(false);
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('announce.error.save'));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (row: AnnouncementItem): Promise<void> => {
    const next: 0 | 1 = row.status === 1 ? 0 : 1;
    setStatusUpdating(row.id);
    try {
      await updateAnnouncementStatus(row.id, next);
      toast.success(next === 1 ? t('announce.enabled') : t('announce.disabled'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('announce.error.operation'));
    } finally {
      setStatusUpdating(null);
    }
  };

  const remove = async (row: AnnouncementItem): Promise<void> => {
    const ok = await confirm({
      title: t('announce.confirmDelete.title', { name: row.title }),
      content: t('announce.confirmDelete.content'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteAnnouncement(row.id);
      toast.success(t('announce.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('announce.error.delete'));
    }
  };

  const toggleScreenId = (id: number): void => {
    patchForm({
      screenIds: form.screenIds.includes(id)
        ? form.screenIds.filter((x) => x !== id)
        : [...form.screenIds, id],
    });
  };

  const scopeLabel = (row: AnnouncementItem): string =>
    row.scope === 'all' ? t('announce.scopeAll') : t('announce.scopeSpecified', { count: row.screenIds?.length ?? 0 });

  const rowActions = (row: AnnouncementItem) => (
    <div className="flex items-center gap-1">
      {perm.has(PERM.ANNOUNCE_UPDATE) ? (
        <Switch
          size="sm"
          checked={row.status === 1}
          disabled={statusUpdating === row.id}
          onChange={() => void toggleStatus(row)}
          name={`announce-status-${row.id}`}
        />
      ) : null}
      {perm.has(PERM.ANNOUNCE_UPDATE) ? (
        <Button size="sm" variant="primary" onClick={() => openEdit(row)}>
          {t('actions.edit', { ns: 'common' })}
        </Button>
      ) : null}
      {perm.has(PERM.ANNOUNCE_DELETE) ? (
        <Dropdown
          items={[{ key: 'delete', label: t('actions.delete', { ns: 'common' }), danger: true, onSelect: () => void remove(row) }]}
          trigger={<DropdownTrigger />}
          triggerLabel={t('announce.moreActions', { name: row.title })}
        />
      ) : null}
    </div>
  );

  const columns: TableColumn<AnnouncementItem>[] = [
    {
      key: 'title',
      title: t('announce.col.title'),
      dataIndex: 'title',
      width: 170,
      ellipsis: true,
      render: (r) => (
        <span className="flex items-center gap-2">
          <Icon name="horn" size={14} className="shrink-0 text-ink-brand" />
          <span className="truncate">{r.title}</span>
        </span>
      ),
    },
    { key: 'content', title: t('announce.col.content'), dataIndex: 'content', ellipsis: true },
    { key: 'scope', title: t('announce.col.scope'), width: 120, render: (r) => scopeLabel(r) },
    { key: 'position', title: t('announce.col.position'), width: 70, render: (r) => (r.position === 'bottom' ? t('announce.positionBottomShort') : t('announce.positionTopShort')) },
    {
      key: 'window',
      title: t('announce.col.window'),
      width: 200,
      render: (r) => {
        if (!r.startAt && !r.endAt) return <span className="text-ink-3">{t('announce.alwaysActive')}</span>;
        return (
          <span className="text-xs text-ink-2">
            {r.startAt ? formatDate(r.startAt) : t('announce.untilNow')} ~ {r.endAt ? formatDate(r.endAt) : t('announce.noLimit')}
          </span>
        );
      },
    },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 90,
      render: (r) =>
        r.status === 1 ? (
          <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-600">{t('announce.statusActive')}</span>
        ) : (
          <span className="rounded bg-canvas px-2 py-0.5 text-xs text-ink-3">{t('announce.statusInactive')}</span>
        ),
    },
    {
      key: 'updatedAt',
      title: t('fields.updatedAt', { ns: 'common' }),
      width: 150,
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

  return (
    <>
      <PageContainer
        title={t('announce.title')}
        description={t('announce.description')}
        actions={
          perm.has(PERM.ANNOUNCE_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={openCreate}>
              {t('announce.createAnnouncement')}
            </Button>
          ) : null
        }
      >
        <div className="flex flex-col gap-3">
          <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
        <SearchField label={t('announce.col.title')}>
          <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t('announce.searchTitlePlaceholder')} className="w-44" />
        </SearchField>
        <SearchField label={t('fields.status', { ns: 'common' })}>
          <Select
            value={(query.status ?? '') as string}
            options={STATUS_OPTIONS}
            className="w-28"
            onChange={(v) => patchQuery({ page: 1, status: v === '' ? '' : Number(v) })}
          />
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
          empty={
            <EmptyState
              title={t('announce.empty.title')}
              description={t('announce.empty.description')}
              icon="horn"
            />
          }
          footer={
            <div className="flex items-center justify-end">
              <QuotaHint limit={data?.quotaLimit} className="mr-auto" />
              <Pagination
                page={data?.page ?? 1}
                pageSize={data?.pageSize ?? 15}
                total={data?.total ?? 0}
                onChange={(page, pageSize) => patchQuery({ page, pageSize })}
              />
            </div>
          }
        />
      )}
        </div>
      </PageContainer>

      {/* 新建 / 编辑公告 */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={editTarget ? t('announce.editTitle') : t('announce.createAnnouncement')}
        width="lg"
        footer={
          <>
            <Button onClick={() => setEditOpen(false)}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={saving} onClick={() => void submitEdit()}>
              {editTarget ? t('actions.save', { ns: 'common' }) : t('announce.publish')}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('announce.field.title')} required className="col-span-2">
            <Input value={form.title} onChange={(e) => patchForm({ title: e.target.value })} placeholder={t('announce.titlePlaceholder')} />
          </Field>
          <Field label={t('announce.field.content')} required className="col-span-2">
            <Textarea
              value={form.content}
              onChange={(e) => patchForm({ content: e.target.value })}
              placeholder={t('announce.contentPlaceholder')}
              rows={3}
            />
          </Field>

          <Field label={t('announce.field.scope')} required>
            <Radio
              value={form.scope}
              onChange={(v) => patchForm({ scope: v as AnnounceScope })}
              options={[
                { value: 'all', label: t('announce.scopeAll') },
                { value: 'specified', label: t('announce.scopeSpecifiedRadio') },
              ]}
            />
          </Field>
          <Field label={t('announce.field.position')}>
            <Select
              value={form.position}
              placeholder={null}
              className="w-full"
              options={[
                { value: 'top', label: t('announce.positionTop') },
                { value: 'bottom', label: t('announce.positionBottom') },
              ]}
              onChange={(v) => patchForm({ position: (v || 'top') as AnnouncePosition })}
            />
          </Field>

          {form.scope === 'specified' ? (
            <Field label={t('announce.field.screens')} required className="col-span-2">
              {screenOptions.length === 0 ? (
                <div className="rounded border border-line bg-canvas px-3 py-4 text-center text-xs text-ink-3">
                  {t('announce.noScreens')}
                </div>
              ) : (
                <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto rounded border border-line bg-canvas p-2">
                  {screenOptions.map((s) => (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={form.screenIds.includes(s.id)}
                        onChange={() => toggleScreenId(s.id)}
                        className="accent-brand"
                      />
                      <span className="truncate" title={s.name}>
                        {s.name}
                      </span>
                    </label>
                  ))}
                </div>
              )}
              <p className="mt-1 text-xs text-ink-3">{t('announce.selectedCount', { count: form.screenIds.length })}</p>
            </Field>
          ) : null}

          <Field label={t('announce.field.bgColor')}>
            <ColorInput value={form.bgColor} onChange={(v) => patchForm({ bgColor: v })} className="w-full" />
          </Field>
          <Field label={t('announce.field.textColor')}>
            <ColorInput value={form.textColor} onChange={(v) => patchForm({ textColor: v })} className="w-full" />
          </Field>
          <Field label={t('announce.field.fontSize', { size: form.fontSize })}>
            <NumberInput
              size="sm"
              min={ANNOUNCE_FONT_MIN}
              max={ANNOUNCE_FONT_MAX}
              value={form.fontSize}
              onChange={(v) => patchForm({ fontSize: v ?? 14 })}
            />
          </Field>
          <Field label={t('announce.field.speed', { speed: form.speed })}>
            <NumberInput
              size="sm"
              min={ANNOUNCE_SPEED_MIN}
              max={ANNOUNCE_SPEED_MAX}
              value={form.speed}
              onChange={(v) => patchForm({ speed: v ?? 20 })}
            />
          </Field>

          <Field name="startAt" label={t('announce.field.startAt')}>
            <DatePicker
              name="startAt"
              showTime
              presets={[]}
              className="w-full"
              value={form.startLocal}
              onChange={(v) => patchForm({ startLocal: v })}
            />
          </Field>
          <Field name="endAt" label={t('announce.field.endAt')}>
            <DatePicker
              name="endAt"
              showTime
              presets={[]}
              className="w-full"
              value={form.endLocal}
              onChange={(v) => patchForm({ endLocal: v })}
            />
          </Field>
          <Field label={t('announce.field.sort')}>
            <NumberInput size="sm" min={0} max={999} value={form.sort} onChange={(v) => patchForm({ sort: v ?? 0 })} />
          </Field>
        </div>
      </Modal>
    </>
  );
}
