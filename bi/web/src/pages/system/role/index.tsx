/**
 * F05b 角色管理（DOC-04 §3.3 / DOC-05 §9.7）。
 * 列表 + 新建/编辑（builtin 锁定 code）+ 授权抽屉（权限树三态勾选，全量提交）。
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { createRole, deleteRole, getRolePermissions, grantRolePermissions, listRoles, updateRole } from '@/api/role';
import { getPermissionTree } from '@/api/permission';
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
  Modal,
  NumberInput,
  Pagination,
  Switch,
  Table,
  Tag,
  Tree,
  toast,
  type TableColumn,
  type TreeNodeData,
} from 'chestnut';
import { useListQuery } from '@/hooks/useListQuery';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import type { EnableStatus, FieldErrorsData } from '@/types/common';
import { PERM } from '@/types/permission';
import type { PermissionNode, Role, RoleListReq, RoleSaveReq } from '@/types/rbac';
import { formatDate } from '@/utils/format';

interface RoleFormState {
  code: string;
  name: string;
  remark: string;
  status: EnableStatus;
  sort: number;
}

const EMPTY_FORM: RoleFormState = { code: '', name: '', remark: '', status: 1, sort: 0 };

/** PermissionNode → Tree 节点：编码作副标题，类型映射图标（DOC-05 §9.7 用图标区分类型） */
function toTreeNodes(nodes: PermissionNode[]): TreeNodeData[] {
  return nodes.map((n) => ({
    id: n.id,
    label: n.name,
    extra: n.code,
    icon: n.type === 'catalog' ? 'menu' : n.type === 'menu' ? 'dashboard' : 'check',
    children: toTreeNodes(n.children),
  }));
}

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 20,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  name: undefined as string | undefined,
};

export default function RolePage() {
  const perm = usePermission();
  const { t } = useTranslation('system');
  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.name === 'string' ? query.name : '');
  const { data, loading, error, run } = useRequest((q: RoleListReq) => listRoles(q));

  const [editor, setEditor] = useState<{ open: boolean; role: Role | null }>({ open: false, role: null });
  const [form, setForm] = useState<RoleFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // 授权抽屉状态：进入时并行拉权限树与已授权集合
  const [grantTarget, setGrantTarget] = useState<Role | null>(null);
  const [checkedIds, setCheckedIds] = useState<number[]>([]);
  const [grantSaving, setGrantSaving] = useState(false);
  const { data: permTree, loading: treeLoading, error: treeError, run: loadTree } = useRequest(() => getPermissionTree());

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  const treeNodes = useMemo(() => toTreeNodes(permTree?.tree ?? []), [permTree]);

  const applySearch = (): void => {
    patchQuery({ page: 1, name: keyword.trim() || undefined });
  };

  const openCreate = (): void => {
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setEditor({ open: true, role: null });
  };

  const openEdit = (row: Role): void => {
    setForm({ code: row.code, name: row.name, remark: row.remark, status: row.status, sort: row.sort });
    setFieldErrors({});
    setEditor({ open: true, role: row });
  };

  const submitEditor = async (): Promise<void> => {
    if (!editor.open) return;
    const errs: Record<string, string> = {};
    if (!form.code.trim()) errs.code = t('role.validation.codeRequired');
    if (!form.name.trim()) errs.name = t('role.validation.nameRequired');
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setSaving(true);
    try {
      const payload: RoleSaveReq = {
        code: form.code,
        name: form.name,
        remark: form.remark,
        status: form.status,
        sort: form.sort,
      };
      if (editor.role) {
        await updateRole(editor.role.id, payload);
        toast.success(t('role.toast.saved'));
      } else {
        await createRole(payload);
        toast.success(t('role.toast.created'));
      }
      setEditor({ open: false, role: null });
      void run(query).catch(() => undefined);
    } catch (err) {
      if (err instanceof ApiError) {
        const fe = (err.data as FieldErrorsData | undefined)?.fieldErrors;
        if (fe && Object.keys(fe).length > 0) setFieldErrors(fe);
        else toast.error(err.message);
      } else {
        toast.error(t('messages.saveFailed', { ns: 'common' }));
      }
    } finally {
      setSaving(false);
    }
  };

  const openGrant = async (row: Role): Promise<void> => {
    setGrantTarget(row);
    setCheckedIds([]);
    void loadTree().catch(() => undefined);
    try {
      const resp = await getRolePermissions(row.id);
      setCheckedIds(resp.permissionIds);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('role.toast.grantLoadFailed'));
    }
  };

  const submitGrant = async (): Promise<void> => {
    if (!grantTarget) return;
    setGrantSaving(true);
    try {
      await grantRolePermissions(grantTarget.id, { permissionIds: checkedIds });
      toast.success(t('role.toast.grantSaved'));
      setGrantTarget(null);
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('messages.saveFailed', { ns: 'common' }));
    } finally {
      setGrantSaving(false);
    }
  };

  const removeRole = async (row: Role): Promise<void> => {
    const ok = await confirm({
      title: t('role.confirm.deleteTitle', { name: row.name }),
      content:
        row.userCount > 0
          ? t('role.confirm.deleteContentWithUsers', { n: row.userCount })
          : t('role.confirm.deleteContent'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteRole(row.id);
      toast.success(t('role.toast.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('messages.deleteFailed', { ns: 'common' }));
    }
  };

  const columns: TableColumn<Role>[] = [
    { key: 'name', title: t('role.columns.name'), dataIndex: 'name', width: 160, ellipsis: true },
    {
      key: 'code',
      title: t('fields.code', { ns: 'common' }),
      width: 160,
      ellipsis: true,
      render: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <span className="font-mono text-13">{r.code}</span>
          {r.builtin ? <Tag tone="neutral">{t('role.tag.builtin')}</Tag> : null}
        </span>
      ),
    },
    { key: 'userCount', title: t('role.columns.userCount'), dataIndex: 'userCount', width: 90, align: 'right' },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 90,
      align: 'center',
      render: (r) => <StatusDot tone={r.status === 1 ? 'success' : 'neutral'} text={r.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })} />,
    },
    {
      key: 'createdAt',
      title: t('fields.createdAt', { ns: 'common' }),
      width: 160,
      render: (r) => <span className="text-ink-2">{formatDate(r.createdAt)}</span>,
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 200,
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1 whitespace-nowrap">
          {perm.has(PERM.ROLE_UPDATE) ? (
            <Button variant="ghost" size="sm" onClick={() => openEdit(r)}>
              {t('actions.edit', { ns: 'common' })}
            </Button>
          ) : null}
          {perm.has(PERM.ROLE_GRANT) ? (
            <Button variant="ghost" size="sm" onClick={() => void openGrant(r)}>
              {t('role.actions.grant')}
            </Button>
          ) : null}
          {perm.has(PERM.ROLE_DELETE) && !r.builtin ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-danger/10"
              onClick={() => void removeRole(r)}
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
        title={t('role.title')}
        actions={
          perm.has(PERM.ROLE_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={openCreate}>
              {t('role.createRole')}
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-3">
          <SearchBar onSearch={applySearch} onReset={() => setKeyword('')} loading={loading}>
        <SearchField label={t('fields.keyword', { ns: 'common' })}>
          <Input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('role.searchPlaceholder')}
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
          footer={
            <div className="flex justify-end">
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

      {/* 新建 / 编辑 */}
      <Modal
        open={editor.open}
        onClose={() => setEditor({ open: false, role: null })}
        title={editor.role ? t('role.modal.editTitle', { name: editor.role.name }) : t('role.createRole')}
        footer={
          <>
            <Button onClick={() => setEditor({ open: false, role: null })}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={saving} onClick={() => void submitEditor()}>
              {t('actions.confirm', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('role.form.code')} required error={fieldErrors.code} hint={editor.role?.builtin ? t('role.form.codeHint') : undefined}>
            <Input
              value={form.code}
              onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
              disabled={Boolean(editor.role?.builtin)}
              placeholder={t('role.form.codePlaceholder')}
              invalid={Boolean(fieldErrors.code)}
            />
          </Field>
          <Field label={t('role.form.name')} required error={fieldErrors.name}>
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              invalid={Boolean(fieldErrors.name)}
            />
          </Field>
          <Field label={t('fields.sort', { ns: 'common' })} hint={t('role.form.sortHint')}>
            <NumberInput value={form.sort} onChange={(v) => setForm((f) => ({ ...f, sort: v ?? 0 }))} />
          </Field>
          <Field label={t('fields.status', { ns: 'common' })}>
            <div className="flex h-8 items-center">
              <Switch
                checked={form.status === 1}
                onChange={(v) => setForm((f) => ({ ...f, status: v ? 1 : 0 }))}
                label={form.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })}
              />
            </div>
          </Field>
          <Field label={t('fields.remark', { ns: 'common' })} className="col-span-2">
            <Input value={form.remark} onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value }))} />
          </Field>
        </div>
      </Modal>

      {/* 授权抽屉：权限树三态勾选 */}
      <Drawer
        open={grantTarget !== null}
        onClose={() => setGrantTarget(null)}
        title={grantTarget ? t('role.grant.title', { name: grantTarget.name }) : t('role.grant.titleFallback')}
        description={t('role.grant.description')}
        width={440}
        footer={
          <>
            <Button onClick={() => setGrantTarget(null)}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={grantSaving} onClick={() => void submitGrant()}>
              {t('actions.save', { ns: 'common' })}
            </Button>
          </>
        }
      >
        {treeError ? (
          <ErrorState
            description={treeError.message}
            traceId={treeError.traceId}
            onRetry={() => void loadTree().catch(() => undefined)}
          />
        ) : (
          <div className={treeLoading ? 'pointer-events-none opacity-50' : undefined}>
            <Tree
              nodes={treeNodes}
              checkedIds={checkedIds}
              onCheckedChange={(ids) => setCheckedIds(ids.filter((id): id is number => typeof id === 'number'))}
              checkable
            />
          </div>
        )}
      </Drawer>
    </>
  );
}
