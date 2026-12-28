/**
 * F08 大屏列表（DOC-04 §3.7 / FR-SCR-01~08）：卡片 / 表格双视图 + 新建 + 复制 +
 * 发布/下线 + 删除 + 进入设计器与投放链接；操作按状态收敛（draft 不能投放）。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import {
  copyScreen,
  createScreen,
  deleteScreen,
  exportScreen,
  importScreen,
  listScreens,
  resetPublishToken,
  revokePublishToken,
  updateScreen,
  updateScreenStatus,
  uploadScreenThumb,
} from '@/api/screen';
import { saveTemplateFromScreen } from '@/api/template';
import { PageContainer } from 'chestnut';
import { Icon } from 'chestnut';
import { SearchBar, SearchField } from 'chestnut';
import { StatusDot } from 'chestnut';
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
  NumberInput,
  Pagination,
  Select,
  Table,
  toast,
  type SelectOption,
  type TableColumn,
} from 'chestnut';
import { QuotaHint } from '@/components/biz/QuotaHint';
import { useListQuery } from '@/hooks/useListQuery';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import { PERM } from '@/types/permission';
import type {
  FitMode,
  ScreenCreateReq,
  ScreenListItem,
  ScreenListReq,
  ScreenStatus,
  ScreenTheme,
} from '@/types/screen';
import { formatDate } from '@/utils/format';
import { countCustomScripts } from '@/utils/screenScript';

const STATUS_TONE: Record<ScreenStatus, 'neutral' | 'success' | 'warning'> = {
  draft: 'neutral',
  published: 'success',
  offline: 'warning',
};

interface CreateFormState {
  name: string;
  category: string;
  preset: string;
  width: number | null;
  height: number | null;
  bgColor: string;
  fitMode: FitMode;
  theme: ScreenTheme;
  refreshInterval: number | null;
  remark: string;
}

const EMPTY_CREATE: CreateFormState = {
  name: '',
  category: '',
  preset: '1920x1080',
  width: 1920,
  height: 1080,
  bgColor: '#0b1a33',
  fitMode: 'scale',
  theme: 'dark',
  refreshInterval: 0,
  remark: '',
};

/** 简介图约束与后端 #53 一致（DOC-04 §3.7）：类型走 accept 预筛，体积双端校验 */
const THUMB_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';
const THUMB_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const THUMB_MAX_BYTES = 5 * 1024 * 1024;

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 12,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  name: undefined as string | undefined,
  status: undefined as ScreenStatus | undefined,
};

export default function ScreenListPage() {
  const perm = usePermission();
  const navigate = useNavigate();
  const { t } = useTranslation('bi');

  const STATUS_TEXT: Record<ScreenStatus, string> = {
    draft: t('screenList.status.draft'),
    published: t('screenList.status.published'),
    offline: t('screenList.status.offline'),
  };

  const STATUS_FILTER: SelectOption[] = [
    { value: 'draft', label: t('screenList.status.draft') },
    { value: 'published', label: t('screenList.status.published') },
    { value: 'offline', label: t('screenList.status.offline') },
  ];

  const SIZE_PRESETS: SelectOption[] = [
    { value: '1920x1080', label: t('screenList.preset.fhd') },
    { value: '1366x768', label: t('screenList.preset.meeting') },
    { value: '2560x1080', label: t('screenList.preset.ultrawide') },
    { value: '3840x2160', label: t('screenList.preset.fourK') },
  ];

  const FIT_OPTIONS: SelectOption<FitMode>[] = [
    { value: 'scale', label: t('screenList.fit.scale') },
    { value: 'width', label: t('screenList.fit.width') },
    { value: 'height', label: t('screenList.fit.height') },
    { value: 'stretch', label: t('screenList.fit.stretch') },
  ];

  const THEME_OPTIONS: SelectOption<ScreenTheme>[] = [
    { value: 'dark', label: t('screenList.theme.dark') },
    { value: 'light', label: t('screenList.theme.light') },
  ];

  const [viewMode, setViewMode] = useState<'card' | 'table'>('card');
  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.name === 'string' ? query.name : '');
  const [statusFilter, setStatusFilter] = useState<string>(query.status === undefined ? '' : String(query.status));
  const { data, loading, error, run } = useRequest((q: ScreenListReq) => listScreens(q));

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateFormState>(EMPTY_CREATE);
  const [creating, setCreating] = useState(false);

  // 编辑弹窗：表单复用 CreateFormState（不含尺寸预设）；简介图单独维护——
  // editThumb 是服务端当前 URL（移除后为空串），pendingThumb 是待上传的本地文件。
  const [editOpen, setEditOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<CreateFormState>(EMPTY_CREATE);
  const [editBgImage, setEditBgImage] = useState('');
  const [editThumb, setEditThumb] = useState('');
  const [pendingThumb, setPendingThumb] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState('');
  const [thumbError, setThumbError] = useState('');
  const [saving, setSaving] = useState(false);
  const thumbInputRef = useRef<HTMLInputElement>(null);
  /** 导入 JSON 文件的隐藏 input */
  const importInputRef = useRef<HTMLInputElement>(null);
  /** 从大屏另存为模板（#62） */
  const [tplOpen, setTplOpen] = useState(false);
  const [tplScreen, setTplScreen] = useState<ScreenListItem | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState('');
  const [tplRemark, setTplRemark] = useState('');
  const [tplSaving, setTplSaving] = useState(false);

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  const applySearch = (): void => {
    patchQuery({
      page: 1,
      name: keyword.trim() || undefined,
      status: (statusFilter || undefined) as ScreenStatus | undefined,
    });
  };

  const resetSearch = (): void => {
    setKeyword('');
    setStatusFilter('');
    patchQuery({ page: 1, name: undefined, status: undefined });
  };

  const submitCreate = async (): Promise<void> => {
    if (!createForm.name.trim()) {
      toast.error(t('screenList.error.nameRequired'));
      return;
    }
    if (!createForm.width || !createForm.height) {
      toast.error(t('screenList.error.sizeRequired'));
      return;
    }
    setCreating(true);
    try {
      const payload: ScreenCreateReq = {
        name: createForm.name,
        category: createForm.category,
        width: createForm.width,
        height: createForm.height,
        bgColor: createForm.bgColor,
        bgImage: '',
        thumb: '',
        fitMode: createForm.fitMode,
        theme: createForm.theme,
        refreshInterval: createForm.refreshInterval ?? 0,
        remark: createForm.remark,
      };
      const created = await createScreen(payload);
      toast.success(t('screenList.created'));
      setCreateOpen(false);
      setCreateForm(EMPTY_CREATE);
      // 创建后直接进入设计器是高频路径（FR-SCR-04）
      if (perm.has(PERM.SCREEN_DESIGN)) navigate(`/bi/screen/${created.id}/design`);
      else void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.create'));
    } finally {
      setCreating(false);
    }
  };

  const publish = async (row: ScreenListItem, next: ScreenStatus): Promise<void> => {
    try {
      const resp = await updateScreenStatus(row.id, { status: next });
      // P1-4 发布强警告：引用 script/http 数据集时后端返回 warnings，须显著展示（D6=B）
      if (next === 'published' && resp.warnings && resp.warnings.length > 0) {
        await confirm({
          title: t('screenList.publishWarnings.title', { name: row.name }),
          content: resp.warnings.join('\n'),
          okText: t('screenList.publishWarnings.ok'),
        });
      }
      toast.success(
        next === 'published' ? t('screenList.published') : next === 'offline' ? t('screenList.offlined') : t('screenList.backToDraftDone'),
      );
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.operation'));
    }
  };

  const openEdit = (row: ScreenListItem): void => {
    setEditId(row.id);
    setEditForm({
      name: row.name,
      category: row.category,
      preset: `${row.width}x${row.height}`,
      width: row.width,
      height: row.height,
      bgColor: row.bgColor || '#0b1a33',
      fitMode: row.fitMode,
      theme: row.theme,
      refreshInterval: row.refreshInterval,
      remark: row.remark,
    });
    // bgImage 不在编辑表单内，但 PUT 为全量替换语义，必须原样带回
    setEditBgImage(row.bgImage);
    setEditThumb(row.thumb);
    setPendingThumb(null);
    setPendingPreview('');
    setThumbError('');
    setEditOpen(true);
  };

  const closeEdit = (): void => {
    setEditOpen(false);
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    setPendingThumb(null);
    setPendingPreview('');
  };

  const pickThumb = (file: File | undefined): void => {
    if (!file) return;
    if (!THUMB_TYPES.has(file.type)) {
      setThumbError(t('screenList.error.thumbType'));
      return;
    }
    if (file.size > THUMB_MAX_BYTES) {
      setThumbError(t('screenList.error.thumbSize'));
      return;
    }
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    setThumbError('');
    setPendingThumb(file);
    setPendingPreview(URL.createObjectURL(file));
  };

  const removeThumb = (): void => {
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    setPendingThumb(null);
    setPendingPreview('');
    setEditThumb('');
    setThumbError('');
  };

  const submitEdit = async (): Promise<void> => {
    if (editId === null) return;
    if (!editForm.name.trim()) {
      toast.error(t('screenList.error.nameRequired'));
      return;
    }
    if (!editForm.width || !editForm.height) {
      toast.error(t('screenList.error.sizeRequired'));
      return;
    }
    setSaving(true);
    try {
      // 先传新图（#53 会落库并清理旧图），再把返回 URL 随基本信息一起提交，
      // 避免全量替换的 PUT 把刚上传的简介图冲掉。
      let thumb = editThumb;
      if (pendingThumb) {
        const res = await uploadScreenThumb(editId, pendingThumb);
        thumb = res.thumb;
      }
      await updateScreen(editId, {
        name: editForm.name,
        category: editForm.category,
        width: editForm.width,
        height: editForm.height,
        bgColor: editForm.bgColor,
        bgImage: editBgImage,
        thumb,
        fitMode: editForm.fitMode,
        theme: editForm.theme,
        refreshInterval: editForm.refreshInterval ?? 0,
        remark: editForm.remark,
      });
      toast.success(t('screenList.updated'));
      closeEdit();
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.save'));
    } finally {
      setSaving(false);
    }
  };

  const copy = async (row: ScreenListItem): Promise<void> => {
    try {
      const resp = await copyScreen(row.id);
      // P1-6：副本含自定义脚本时后端返回 warnings，显著提示审计
      if (resp.warnings && resp.warnings.length > 0) {
        await confirm({
          title: t('screenList.scriptWarning.title'),
          content: resp.warnings.join('\n'),
          okText: t('screenList.publishWarnings.ok'),
        });
      }
      toast.success(t('screenList.copied', { name: row.name }));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.copy'));
    }
  };

  const remove = async (row: ScreenListItem): Promise<void> => {
    const ok = await confirm({
      title: t('screenList.confirmDelete.title', { name: row.name }),
      content: t('screenList.confirmDelete.content', { count: row.widgetCount }),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteScreen(row.id);
      toast.success(t('screenList.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.delete'));
    }
  };

  /** #55 导出：拉取 JSON 载荷并触发浏览器下载（文件名含大屏名称与日期） */
  const exportOne = async (row: ScreenListItem): Promise<void> => {
    try {
      const data = await exportScreen(row.id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${row.name}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(t('screenList.exported', { name: row.name }));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.export'));
    }
  };

  /** #56 导入：解析 JSON 文件 → 新建大屏（草稿），随后刷新列表 */
  const importFile = async (file: File): Promise<void> => {
    try {
      const raw = await file.text();
      const payload = JSON.parse(raw) as Parameters<typeof importScreen>[0];
      if (!payload || typeof payload !== 'object' || payload.version !== '1') {
        throw new Error(t('screenList.error.invalidImportFile'));
      }
      // P1-6：含自定义脚本的屏导入前强确认（脚本将在投放页以页面权限执行）
      const scriptCount = countCustomScripts(payload.widgets);
      if (scriptCount > 0) {
        const ok = await confirm({
          title: t('screenList.scriptWarning.title'),
          content: t('screenList.scriptWarning.importContent', { count: scriptCount }),
          okText: t('screenList.scriptWarning.importOk'),
          danger: true,
        });
        if (!ok) return;
      }
      const created = await importScreen(payload);
      toast.success(t('screenList.imported', { name: created.name }));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : err instanceof ApiError ? err.message : t('screenList.error.import'), { duration: 6000 });
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const openSaveTemplate = (row: ScreenListItem): void => {
    setTplScreen(row);
    setTplName(t('screenList.tplNameDefault', { name: row.name }));
    setTplCategory(row.category);
    setTplRemark('');
    setTplOpen(true);
  };

  const submitSaveTemplate = async (): Promise<void> => {
    if (!tplScreen) return;
    if (!tplName.trim()) {
      toast.error(t('screenList.error.tplNameRequired'));
      return;
    }
    setTplSaving(true);
    try {
      await saveTemplateFromScreen(tplScreen.id, {
        name: tplName.trim(),
        category: tplCategory,
        remark: tplRemark,
      });
      toast.success(t('screenList.savedAsTemplate', { name: tplName.trim() }));
      setTplOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.saveTemplate'));
    } finally {
      setTplSaving(false);
    }
  };

  /**
   * 投放链接（DOC-04 §3.7 令牌规则 / §3.19）：列表/详情不回明文令牌，
   * 明文仅发布动作响应返回一次——对已发布大屏幂等重复提交 published 取令牌
   * （不刷新 publishAt、不更换令牌）。令牌已撤销（hasPublishToken=false）时
   * 不触发发布补发，提示先重置，避免撤销被点击投放悄悄撤销。
   */
  const viewPath = async (row: ScreenListItem): Promise<string | null> => {
    if (!row.hasPublishToken) {
      toast.error(t('screenList.error.publishTokenRevoked'));
      return null;
    }
    const resp = await updateScreenStatus(row.id, { status: 'published' }).catch(() => null);
    if (!resp?.publishToken) {
      toast.error(t('screenList.error.publishTokenMissing'));
      return null;
    }
    return `/screen/${row.code || row.id}/view?token=${resp.publishToken}`;
  };

  /** 「投放」按钮：新标签打开投放链接，缺令牌按「请先发布」提示 */
  const openDeliver = (row: ScreenListItem): void => {
    void viewPath(row).then((path) => {
      if (!path) return;
      window.open(path, '_blank');
    });
  };

  /** 「复制投放链接」：与「投放」共用同一链接生成函数 */
  const copyViewUrl = (row: ScreenListItem): void => {
    void viewPath(row).then((path) => {
      if (!path) return;
      void navigator.clipboard.writeText(`${window.location.origin}${path}`).then(
        () => toast.success(t('screenList.linkCopied')),
        () => toast.error(t('screenList.error.copyLink')),
      );
    });
  };

  /** 重置投放令牌（#108）：二次确认后铸新令牌，旧链接立即失效，新链接复制到剪贴板 */
  const resetToken = async (row: ScreenListItem): Promise<void> => {
    const ok = await confirm({
      title: t('screenList.confirmResetToken.title', { name: row.name }),
      content: t('screenList.confirmResetToken.content'),
      okText: t('screenList.actions.resetToken'),
      danger: true,
    });
    if (!ok) return;
    try {
      const resp = await resetPublishToken(row.id);
      if (resp.publishToken) {
        await navigator.clipboard.writeText(
          `${window.location.origin}/screen/${row.code || row.id}/view?token=${resp.publishToken}`,
        ).catch(() => undefined);
      }
      toast.success(t('screenList.tokenReset'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.operation'));
    }
  };

  /** 撤销投放令牌（#109）：二次确认后清空令牌，旧链接立即失效 */
  const revokeToken = async (row: ScreenListItem): Promise<void> => {
    const ok = await confirm({
      title: t('screenList.confirmRevokeToken.title', { name: row.name }),
      content: t('screenList.confirmRevokeToken.content'),
      okText: t('screenList.actions.revokeToken'),
      danger: true,
    });
    if (!ok) return;
    try {
      await revokePublishToken(row.id);
      toast.success(t('screenList.tokenRevoked'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('screenList.error.operation'));
    }
  };

  const rowActions = (row: ScreenListItem): Array<{ key: string; node: ReactNode }> => {
    const actions: Array<{ key: string; node: ReactNode }> = [];
    if (perm.has(PERM.SCREEN_DESIGN)) {
      actions.push({
        key: 'design',
        node: (
          <Button size="sm" onClick={() => navigate(`/bi/screen/${row.id}/design`)}>
            {t('actions.design', { ns: 'common' })}
          </Button>
        ),
      });
    }
    if (row.status === 'published' && perm.has(PERM.SCREEN_PUBLISH)) {
      actions.push({
        key: 'view',
        node: (
          <Button size="sm" variant="ghost" onClick={() => openDeliver(row)}>
            {t('screenList.actions.deliver')}
          </Button>
        ),
      });
    }
    return actions;
  };

  const moreItems = (row: ScreenListItem) => {
    const items = [];
    if (perm.has(PERM.SCREEN_UPDATE)) {
      items.push({ key: 'edit', label: t('actions.edit', { ns: 'common' }), onSelect: () => openEdit(row) });
    }
    if (row.status === 'published' && perm.has(PERM.SCREEN_PUBLISH)) {
      items.push({ key: 'copyUrl', label: t('screenList.actions.copyLink'), onSelect: () => copyViewUrl(row) });
    }
    if (perm.has(PERM.SCREEN_PUBLISH)) {
      if (row.status !== 'published') {
        items.push({ key: 'publish', label: t('screenList.actions.publish'), onSelect: () => void publish(row, 'published') });
      }
      if (row.status === 'published') {
        items.push({ key: 'offline', label: t('screenList.actions.offline'), onSelect: () => void publish(row, 'offline') });
      }
      if (row.status === 'offline') {
        items.push({ key: 'draft', label: t('screenList.actions.backToDraft'), onSelect: () => void publish(row, 'draft') });
      }
    }
    if (perm.has(PERM.SCREEN_PUBLISH) && row.hasPublishToken) {
      items.push({ key: 'resetToken', label: t('screenList.actions.resetToken'), onSelect: () => void resetToken(row) });
      items.push({ key: 'revokeToken', label: t('screenList.actions.revokeToken'), danger: true, onSelect: () => void revokeToken(row) });
    }
    if (perm.has(PERM.SCREEN_PUBLISH) && !row.hasPublishToken && row.status === 'published') {
      // 令牌已撤销的已发布大屏：重置是恢复投放的入口。
      items.push({ key: 'resetToken', label: t('screenList.actions.resetToken'), onSelect: () => void resetToken(row) });
    }
    if (perm.has(PERM.SCREEN_COPY)) {
      items.push({ key: 'copy', label: t('actions.copy', { ns: 'common' }), onSelect: () => void copy(row) });
    }
    if (perm.has(PERM.TEMPLATE_CREATE)) {
      items.push({ key: 'saveTemplate', label: t('screenList.actions.saveAsTemplate'), onSelect: () => openSaveTemplate(row) });
    }
    if (perm.has(PERM.SCREEN_VIEW)) {
      items.push({ key: 'export', label: t('actions.export', { ns: 'common' }), onSelect: () => void exportOne(row) });
    }
    if (perm.has(PERM.SCREEN_DELETE)) {
      items.push({
        key: 'delete',
        label: t('actions.delete', { ns: 'common' }),
        danger: true,
        divider: items.length > 0,
        onSelect: () => void remove(row),
      });
    }
    return items;
  };

  const columns: TableColumn<ScreenListItem>[] = [
    { key: 'name', title: t('fields.name', { ns: 'common' }), dataIndex: 'name', width: 200, ellipsis: true },
    { key: 'category', title: t('fields.category', { ns: 'common' }), width: 110, render: (r) => r.category || '—' },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 100,
      render: (r) => <StatusDot tone={STATUS_TONE[r.status]} text={STATUS_TEXT[r.status]} />,
    },
    { key: 'size', title: t('screenList.col.canvas'), width: 110, render: (r) => `${r.width} × ${r.height}` },
    { key: 'widgetCount', title: t('screenList.col.widgets'), dataIndex: 'widgetCount', width: 80, align: 'right' },
    { key: 'ownerName', title: t('fields.owner', { ns: 'common' }), width: 100, render: (r) => r.ownerName || '—' },
    {
      key: 'updatedAt',
      title: t('fields.updatedAt', { ns: 'common' }),
      width: 160,
      render: (r) => <span className="text-ink-2">{formatDate(r.updatedAt)}</span>,
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 150,
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
          {rowActions(r).map((a) => (
            <span key={a.key}>{a.node}</span>
          ))}
          {moreItems(r).length > 0 ? (
            <Dropdown items={moreItems(r)} trigger={<DropdownTrigger />} triggerLabel={t('screenList.moreActions', { name: r.name })} />
          ) : null}
        </div>
      ),
    },
  ];

  const rows = data?.list ?? [];

  return (
    <>
      <PageContainer
        title={t('screenList.title')}
        actions={
          <div className="flex items-center gap-2">
            <div className="flex overflow-hidden rounded border border-line" role="group" aria-label={t('screenList.viewToggle')}>
              <button
                type="button"
                aria-label={t('screenList.viewCard')}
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
                aria-label={t('screenList.viewTable')}
                aria-pressed={viewMode === 'table'}
                onClick={() => setViewMode('table')}
                className={`flex size-8 items-center justify-center border-l border-line transition-colors ${
                  viewMode === 'table' ? 'bg-brand-subtle text-ink-brand' : 'text-ink-3 hover:bg-canvas'
                }`}
              >
                <Icon name="list" size={15} />
              </button>
            </div>
            {perm.has(PERM.SCREEN_CREATE) ? (
              <>
                {/* #56 导入：隐藏 file input 触发 JSON 选择 */}
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void importFile(file);
                  }}
                />
                <Button variant="ghost" icon="download" onClick={() => importInputRef.current?.click()}>
                  {t('actions.import', { ns: 'common' })}
                </Button>
                <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
                  {t('screenList.createScreen')}
                </Button>
              </>
            ) : null}
          </div>
        }
      >
        <div className="flex flex-col gap-3">

      <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
        <SearchField label={t('fields.name', { ns: 'common' })}>
          <Input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder={t('screenList.searchNamePlaceholder')} className="w-44" />
        </SearchField>
        <SearchField label={t('fields.status', { ns: 'common' })}>
          <Select options={STATUS_FILTER} value={statusFilter} onChange={(v) => setStatusFilter(v)} className="w-32" />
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
            <div className="rounded-lg border border-line bg-surface py-10">
              <EmptyState
                title={t('screenList.empty.title')}
                description={t('screenList.empty.description')}
                icon="dashboard"
                action={
                  perm.has(PERM.SCREEN_CREATE) ? (
                    <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
                      {t('screenList.createScreen')}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {rows.map((row) => (
                <article
                  key={row.id}
                  className="group flex flex-col overflow-hidden rounded-lg border border-line bg-surface transition-colors hover:border-brand/50"
                >
                  {/* 画布缩略：优先展示简介图，未设置/加载失败回落背景色 */}
                  <button
                    type="button"
                    aria-label={t('screenList.openDesigner', { name: row.name })}
                    onClick={() => perm.has(PERM.SCREEN_DESIGN) && navigate(`/bi/screen/${row.id}/design`)}
                    className="relative block w-full"
                    style={{ aspectRatio: `${row.width} / ${Math.min(row.height, row.width * 0.5625)}` }}
                  >
                    <span
                      className="absolute inset-0"
                      style={{ background: row.bgColor || '#0b1a33' }}
                      aria-hidden
                    />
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
                    ) : null}
                    <span className="absolute bottom-1.5 right-2 text-xs text-on-solid/80">
                      {row.width} × {row.height}
                    </span>
                  </button>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-14 font-medium">{row.name}</h3>
                      <StatusDot tone={STATUS_TONE[row.status]} text={STATUS_TEXT[row.status]} />
                    </div>
                    <p className="text-xs text-ink-3">
                      {t('screenList.widgetCountSummary', { count: row.widgetCount, time: formatDate(row.updatedAt) })}
                    </p>
                    <div className="mt-auto flex items-center justify-end gap-1 pt-1">
                      {rowActions(row).map((a) => (
                        <span key={a.key}>{a.node}</span>
                      ))}
                      {moreItems(row).length > 0 ? (
                        <Dropdown items={moreItems(row)} trigger={<DropdownTrigger />} triggerLabel={t('screenList.moreActions', { name: row.name })} />
                      ) : null}
                    </div>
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

      {/* 新建大屏 */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('screenList.createScreen')}
        footer={
          <>
            <Button onClick={() => setCreateOpen(false)}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={creating} onClick={() => void submitCreate()}>
              {t('screenList.createAndDesign')}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('fields.name', { ns: 'common' })} required className="col-span-2">
            <Input value={createForm.name} onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <Field label={t('fields.category', { ns: 'common' })}>
            <Input
              value={createForm.category}
              onChange={(e) => setCreateForm((f) => ({ ...f, category: e.target.value }))}
              placeholder={t('screenList.categoryPlaceholder')}
            />
          </Field>
          <Field label={t('screenList.field.preset')}>
            <Select
              options={SIZE_PRESETS}
              value={createForm.preset}
              onChange={(v) => {
                const custom = v === '';
                if (custom) {
                  setCreateForm((f) => ({ ...f, preset: '' }));
                  return;
                }
                const [w, h] = (v || '1920x1080').split('x');
                setCreateForm((f) => ({ ...f, preset: v, width: Number(w), height: Number(h) }));
              }}
            />
          </Field>
          <Field label={t('screenList.field.width')} required>
            <NumberInput
              value={createForm.width}
              onChange={(v) => setCreateForm((f) => ({ ...f, width: v }))}
              min={320}
              max={7680}
            />
          </Field>
          <Field label={t('screenList.field.height')} required>
            <NumberInput
              value={createForm.height}
              onChange={(v) => setCreateForm((f) => ({ ...f, height: v }))}
              min={240}
              max={4320}
            />
          </Field>
          <Field label={t('screenList.field.bgColor')}>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={t('screenList.field.bgColor')}
                value={createForm.bgColor}
                onChange={(e) => setCreateForm((f) => ({ ...f, bgColor: e.target.value }))}
                className="size-8 shrink-0 cursor-pointer rounded border border-line bg-surface"
              />
              <Input
                value={createForm.bgColor}
                onChange={(e) => setCreateForm((f) => ({ ...f, bgColor: e.target.value }))}
                className="font-mono"
              />
            </div>
          </Field>
          <Field label={t('screenList.field.fitMode')} hint={t('screenList.field.fitModeHint')}>
            <Select options={FIT_OPTIONS} value={createForm.fitMode} onChange={(v) => setCreateForm((f) => ({ ...f, fitMode: (v || 'scale') as FitMode }))} />
          </Field>
          <Field label={t('screenList.field.theme')}>
            <Select options={THEME_OPTIONS} value={createForm.theme} onChange={(v) => setCreateForm((f) => ({ ...f, theme: (v || 'dark') as ScreenTheme }))} />
          </Field>
          <Field label={t('screenList.field.refreshInterval')} hint={t('screenList.field.refreshIntervalHint')}>
            <NumberInput
              value={createForm.refreshInterval}
              onChange={(v) => setCreateForm((f) => ({ ...f, refreshInterval: v }))}
              min={0}
              max={86400}
            />
          </Field>
          <Field label={t('fields.remark', { ns: 'common' })} className="col-span-2">
            <Input value={createForm.remark} onChange={(e) => setCreateForm((f) => ({ ...f, remark: e.target.value }))} />
          </Field>
        </div>
      </Modal>

      {/* 编辑大屏：基本信息 + 简介图（DOC-04 §3.7 #44/#53） */}
      <Modal
        open={editOpen}
        onClose={closeEdit}
        title={t('screenList.editScreen')}
        footer={
          <>
            <Button onClick={closeEdit}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={saving} onClick={() => void submitEdit()}>
              {t('actions.save', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('fields.name', { ns: 'common' })} required className="col-span-2">
            <Input value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <Field label={t('fields.category', { ns: 'common' })}>
            <Input
              value={editForm.category}
              onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
              placeholder={t('screenList.categoryPlaceholder')}
            />
          </Field>
          <Field label={t('screenList.field.theme')}>
            <Select options={THEME_OPTIONS} value={editForm.theme} onChange={(v) => setEditForm((f) => ({ ...f, theme: (v || 'dark') as ScreenTheme }))} />
          </Field>
          <Field label={t('screenList.field.width')} required>
            <NumberInput
              value={editForm.width}
              onChange={(v) => setEditForm((f) => ({ ...f, width: v }))}
              min={320}
              max={7680}
            />
          </Field>
          <Field label={t('screenList.field.height')} required>
            <NumberInput
              value={editForm.height}
              onChange={(v) => setEditForm((f) => ({ ...f, height: v }))}
              min={240}
              max={4320}
            />
          </Field>
          <Field label={t('screenList.field.bgColor')}>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={t('screenList.field.bgColor')}
                value={editForm.bgColor}
                onChange={(e) => setEditForm((f) => ({ ...f, bgColor: e.target.value }))}
                className="size-8 shrink-0 cursor-pointer rounded border border-line bg-surface"
              />
              <Input
                value={editForm.bgColor}
                onChange={(e) => setEditForm((f) => ({ ...f, bgColor: e.target.value }))}
                className="font-mono"
              />
            </div>
          </Field>
          <Field label={t('screenList.field.fitMode')} hint={t('screenList.field.fitModeHint')}>
            <Select options={FIT_OPTIONS} value={editForm.fitMode} onChange={(v) => setEditForm((f) => ({ ...f, fitMode: (v || 'scale') as FitMode }))} />
          </Field>
          <Field label={t('screenList.field.refreshInterval')} hint={t('screenList.field.refreshIntervalHint')}>
            <NumberInput
              value={editForm.refreshInterval}
              onChange={(v) => setEditForm((f) => ({ ...f, refreshInterval: v }))}
              min={0}
              max={86400}
            />
          </Field>
          <Field label={t('fields.remark', { ns: 'common' })} className="col-span-2">
            <Input value={editForm.remark} onChange={(e) => setEditForm((f) => ({ ...f, remark: e.target.value }))} />
          </Field>
          <Field label={t('screenList.field.thumb')} hint={t('screenList.field.thumbHint')} className="col-span-2">
            <div className="flex items-start gap-3">
              <div className="relative h-24 w-44 shrink-0 overflow-hidden rounded border border-line bg-canvas">
                {pendingPreview || editThumb ? (
                  <img
                    src={pendingPreview || editThumb}
                    alt={t('screenList.thumbPreviewAlt')}
                    className="size-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.visibility = 'hidden';
                    }}
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-xs text-ink-3">{t('screenList.noCover')}</div>
                )}
              </div>
              <div className="flex flex-col items-start gap-2">
                <div className="flex gap-2">
                  <Button size="sm" icon="upload" onClick={() => thumbInputRef.current?.click()}>
                    {editThumb || pendingThumb ? t('screenList.changeImage') : t('screenList.uploadImage')}
                  </Button>
                  {(editThumb || pendingThumb) && (
                    <Button size="sm" variant="ghost" onClick={removeThumb}>
                      {t('screenList.removeImage')}
                    </Button>
                  )}
                </div>
                {pendingThumb ? (
                  <p className="text-xs text-ink-3">{t('screenList.pendingThumb', { name: pendingThumb.name })}</p>
                ) : null}
                {thumbError ? <p className="text-xs text-danger">{thumbError}</p> : null}
              </div>
              <input
                ref={thumbInputRef}
                type="file"
                accept={THUMB_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  pickThumb(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </Field>
        </div>
      </Modal>

      {/* 从大屏另存为模板（#62） */}
      <Modal
        open={tplOpen}
        onClose={() => setTplOpen(false)}
        title={t('screenList.saveAsTemplateTitle', { name: tplScreen?.name ?? '' })}
        footer={
          <>
            <Button onClick={() => setTplOpen(false)}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={tplSaving} onClick={() => void submitSaveTemplate()}>
              {t('screenList.saveAsTemplateBtn')}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('screenList.field.tplName')} required className="col-span-2">
            <Input value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder={t('screenList.tplNamePlaceholder')} />
          </Field>
          <Field label={t('fields.category', { ns: 'common' })}>
            <Input value={tplCategory} onChange={(e) => setTplCategory(e.target.value)} placeholder={t('screenList.categoryPlaceholderShort')} />
          </Field>
          <Field label={t('fields.remark', { ns: 'common' })}>
            <Input value={tplRemark} onChange={(e) => setTplRemark(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </>
  );
}
