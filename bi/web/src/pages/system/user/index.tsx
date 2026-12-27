/**
 * F05a 用户管理（DOC-01 §4.6 / DOC-03 §9 场景 A）。
 * 列表筛选 + 新建/编辑（含角色分配）+ 启停 + 重置密码 + 删除；
 * 按钮显隐按 PERM.system:user:* 收敛，无权限的操作不渲染而不是置灰。
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { getDeptOptions } from '@/api/dept';
import { listRoleOptions } from '@/api/role';
import {
  createUser,
  deleteUser,
  listUsers,
  resetUserPassword,
  updateUser,
  updateUserStatus,
} from '@/api/user';
import { PageContainer } from 'chestnut';
import { SearchBar, SearchField } from 'chestnut';
import { StatusDot } from 'chestnut';
import {
  Button,
  Checkbox,
  confirm,
  ErrorState,
  Field,
  Input,
  Modal,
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
import type { EnableStatus, FieldErrorsData } from '@/types/common';
import { PERM } from '@/types/permission';
import type { DeptOption } from '@/types/dept';
import type { User, UserListReq } from '@/types/rbac';
import { formatDate } from '@/utils/format';

interface UserFormState {
  username: string;
  password: string;
  nickname: string;
  email: string;
  phone: string;
  /** 归属部门 id，0=未分配（DOC-04 §3.18） */
  deptId: number;
  status: EnableStatus;
  roleIds: number[];
}

const EMPTY_FORM: UserFormState = {
  username: '',
  password: '',
  nickname: '',
  email: '',
  phone: '',
  deptId: 0,
  status: 1,
  roleIds: [],
};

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

/** 筛选 / 分页进 URL：管理端不做 keep-alive，切页签或刷新后按 URL 恢复「已提交」的条件 */
const LIST_QUERY_DEFAULTS = {
  page: 1,
  pageSize: 20,
  // 筛选键必须全部列出：URL 回读按默认值类型转换，undefined 表示「未筛选」
  username: undefined as string | undefined,
  status: undefined as EnableStatus | undefined,
  deptId: undefined as number | undefined,
};

export default function UserPage() {
  const perm = usePermission();
  const { t } = useTranslation('system');
  const statusOptions = [
    { value: '1', label: t('state.enabled', { ns: 'common' }) },
    { value: '0', label: t('state.disabled', { ns: 'common' }) },
  ];
  const [query, patchQuery] = useListQuery(LIST_QUERY_DEFAULTS);
  const [keyword, setKeyword] = useState<string>(typeof query.username === 'string' ? query.username : '');
  const [statusFilter, setStatusFilter] = useState<string>(query.status === undefined ? '' : String(query.status));
  const [deptFilter, setDeptFilter] = useState<string>(query.deptId === undefined ? '' : String(query.deptId));
  const { data, loading, error, run } = useRequest((q: UserListReq) => listUsers(q));

  // 角色下拉选项仅需登录即可获取（DOC-04 §3.1 #11），供表单的角色勾选
  const { data: roleData, run: loadRoles } = useRequest(() => listRoleOptions());
  const roleOptions = roleData ?? [];

  // 部门下拉仅需登录（DOC-04 §3.1 #89），供筛选与表单归属选择
  const { data: deptData, run: loadDepts } = useRequest(() => getDeptOptions());
  const deptOptions: DeptOption[] = deptData?.items ?? [];
  const deptNameOf = (id: number): string => deptOptions.find((d) => d.id === id)?.pathName ?? '';

  const [editor, setEditor] = useState<{ open: boolean; user: User | null }>({ open: false, user: null });
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);
  useEffect(() => {
    void loadRoles().catch(() => undefined);
  }, [loadRoles]);
  useEffect(() => {
    void loadDepts().catch(() => undefined);
  }, [loadDepts]);

  const applySearch = (): void => {
    patchQuery({
      page: 1,
      username: keyword.trim() || undefined,
      status: statusFilter === '' ? undefined : ((Number(statusFilter) || 0) as EnableStatus),
      deptId: deptFilter === '' ? undefined : Number(deptFilter),
    });
  };

  const resetSearch = (): void => {
    setKeyword('');
    setStatusFilter('');
    setDeptFilter('');
    patchQuery({ page: 1, username: undefined, status: undefined, deptId: undefined });
  };

  const openCreate = (): void => {
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setEditor({ open: true, user: null });
  };

  const openEdit = (row: User): void => {
    setForm({
      username: row.username,
      password: '',
      nickname: row.nickname,
      email: row.email,
      phone: row.phone,
      deptId: row.deptId,
      status: row.status,
      roleIds: row.roles.map((r) => r.id),
    });
    setFieldErrors({});
    setEditor({ open: true, user: row });
  };

  const submitEditor = async (): Promise<void> => {
    if (!editor.open) return;
    const errs: Record<string, string> = {};
    if (!form.username.trim()) errs.username = t('user.validation.usernameRequired');
    if (!editor.user && !form.password) errs.password = t('user.validation.passwordRequired');
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setSaving(true);
    try {
      if (editor.user) {
        await updateUser(editor.user.id, {
          username: form.username,
          nickname: form.nickname,
          email: form.email,
          phone: form.phone,
          deptId: form.deptId,
          status: form.status,
          roleIds: form.roleIds,
        });
        toast.success(t('user.toast.saved'));
      } else {
        await createUser({
          username: form.username,
          password: form.password,
          nickname: form.nickname,
          email: form.email,
          phone: form.phone,
          deptId: form.deptId,
          status: form.status,
          roleIds: form.roleIds,
        });
        toast.success(t('user.toast.created'));
      }
      setEditor({ open: false, user: null });
      void run(query).catch(() => undefined);
    } catch (err) {
      handleFormError(err, setFieldErrors, t('messages.saveFailed', { ns: 'common' }));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (row: User, next: boolean): Promise<void> => {
    try {
      await updateUserStatus(row.id, { status: next ? 1 : 0 });
      toast.success(next ? t('user.toast.enabled') : t('user.toast.disabled'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('messages.operationFailed', { ns: 'common' }));
    }
  };

  const submitReset = async (): Promise<void> => {
    if (!resetTarget) return;
    if (!newPassword) {
      toast.error(t('user.toast.resetRequired'));
      return;
    }
    try {
      await resetUserPassword(resetTarget.id, { password: newPassword });
      toast.success(t('user.toast.resetSuccess'));
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('user.toast.resetFailed'));
    }
  };

  const removeUser = async (row: User): Promise<void> => {
    const ok = await confirm({
      title: t('user.confirm.deleteTitle', { name: row.username }),
      content: t('user.confirm.deleteContent'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteUser(row.id);
      toast.success(t('user.toast.deleted'));
      void run(query).catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('messages.deleteFailed', { ns: 'common' }));
    }
  };

  const columns: TableColumn<User>[] = [
    { key: 'username', title: t('user.columns.username'), dataIndex: 'username', width: 140, ellipsis: true },
    { key: 'nickname', title: t('user.columns.nickname'), width: 140, ellipsis: true, render: (r) => r.nickname || '—' },
    {
      key: 'roles',
      title: t('user.columns.roles'),
      render: (r) => r.roles.map((role) => role.name).join('、') || '—',
    },
    {
      key: 'deptId',
      title: t('user.columns.dept'),
      render: (r) => deptNameOf(r.deptId) || '—',
    },
    { key: 'email', title: t('user.columns.email'), ellipsis: true, render: (r) => r.email || '—' },
    { key: 'phone', title: t('user.columns.phone'), width: 130, render: (r) => r.phone || '—' },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 90,
      align: 'center',
      render: (r) =>
        perm.has(PERM.USER_STATUS) ? (
          <Switch checked={r.status === 1} size="sm" onChange={(v) => void toggleStatus(r, v)} />
        ) : (
          <StatusDot tone={r.status === 1 ? 'success' : 'neutral'} text={r.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })} />
        ),
    },
    {
      key: 'lastLoginAt',
      title: t('user.columns.lastLogin'),
      width: 160,
      render: (r) => <span className="text-ink-2">{formatDate(r.lastLoginAt)}</span>,
    },
    {
      key: 'actions',
      title: t('fields.actions', { ns: 'common' }),
      width: 180,
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1 whitespace-nowrap">
          {perm.has(PERM.USER_UPDATE) ? (
            <Button variant="ghost" size="sm" onClick={() => openEdit(r)}>
              {t('actions.edit', { ns: 'common' })}
            </Button>
          ) : null}
          {perm.has(PERM.USER_RESET_PWD) ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setResetTarget(r);
                setNewPassword('');
              }}
            >
              {t('user.actions.resetPassword')}
            </Button>
          ) : null}
          {perm.has(PERM.USER_DELETE) ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-danger/10"
              onClick={() => void removeUser(r)}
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
        title={t('user.title')}
        actions={
          perm.has(PERM.USER_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={openCreate}>
              {t('user.createUser')}
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-3">
          <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
        <SearchField label={t('fields.keyword', { ns: 'common' })}>
          <Input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('user.columns.username')}
            className="w-44"
          />
        </SearchField>
        <SearchField label={t('fields.status', { ns: 'common' })}>
          <Select options={statusOptions} value={statusFilter} onChange={(v) => setStatusFilter(v)} className="w-28" />
        </SearchField>
        <SearchField label={t('user.columns.dept')}>
          <Select
            options={[
              { value: '', label: t('user.filter.allDepts') },
              ...deptOptions.map((d) => ({ value: String(d.id), label: d.pathName })),
            ]}
            value={deptFilter}
            onChange={(v) => setDeptFilter(v)}
            className="w-44"
          />
        </SearchField>
      </SearchBar>

      {error && !data ? (
        <ErrorState
          description={error.message}
          traceId={error.traceId}
          onRetry={() => void run(query).catch(() => undefined)}
        />
      ) : (
        <Table
          columns={columns}
          dataSource={data?.list ?? []}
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

      {/* 新建 / 编辑 */}
      <Modal
        open={editor.open}
        onClose={() => setEditor({ open: false, user: null })}
        title={editor.user ? t('user.modal.editTitle', { name: editor.user.username }) : t('user.createUser')}
        footer={
          <>
            <Button onClick={() => setEditor({ open: false, user: null })}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={saving} onClick={() => void submitEditor()}>
              {t('actions.confirm', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('user.form.username')} required error={fieldErrors.username}>
            <Input
              value={form.username}
              onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
              disabled={Boolean(editor.user)}
              placeholder={t('user.form.usernamePlaceholder')}
              invalid={Boolean(fieldErrors.username)}
            />
          </Field>
          {editor.user ? null : (
            <Field label={t('user.form.password')} required error={fieldErrors.password}>
              <Input
                type="password"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                invalid={Boolean(fieldErrors.password)}
              />
            </Field>
          )}
          <Field label={t('user.form.nickname')} error={fieldErrors.nickname}>
            <Input
              value={form.nickname}
              onChange={(e) => setForm((f) => ({ ...f, nickname: e.target.value }))}
              invalid={Boolean(fieldErrors.nickname)}
            />
          </Field>
          <Field label={t('user.form.email')} error={fieldErrors.email}>
            <Input
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              invalid={Boolean(fieldErrors.email)}
            />
          </Field>
          <Field label={t('user.form.phone')} error={fieldErrors.phone}>
            <Input
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              invalid={Boolean(fieldErrors.phone)}
            />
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
          <Field label={t('user.form.dept')} className="col-span-2" hint={t('user.form.deptHint')}>
            <Select
              options={[
                { value: '0', label: t('user.filter.unassigned') },
                ...deptOptions.map((d) => ({ value: String(d.id), label: d.pathName })),
              ]}
              value={String(form.deptId)}
              onChange={(v) => setForm((f) => ({ ...f, deptId: Number(v) || 0 }))}
            />
          </Field>
          <Field label={t('user.form.roles')} className="col-span-2" hint={t('user.form.rolesHint')}>
            <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
              {roleOptions.length === 0 ? <span className="text-xs text-ink-3">{t('user.form.noRoles')}</span> : null}
              {roleOptions.map((o) => (
                <Checkbox
                  key={o.id}
                  checked={form.roleIds.includes(o.id)}
                  label={o.name}
                  onChange={(v) =>
                    setForm((f) => ({
                      ...f,
                      roleIds: v ? [...f.roleIds, o.id] : f.roleIds.filter((x) => x !== o.id),
                    }))
                  }
                />
              ))}
            </div>
          </Field>
        </div>
      </Modal>

      {/* 重置密码 */}
      <Modal
        open={resetTarget !== null}
        onClose={() => setResetTarget(null)}
        title={resetTarget ? t('user.modal.resetTitle', { name: resetTarget.username }) : t('user.modal.resetTitleFallback')}
        width="sm"
        footer={
          <>
            <Button onClick={() => setResetTarget(null)}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" onClick={() => void submitReset()}>
              {t('actions.confirm', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <Field label={t('user.modal.newPassword')} required hint={t('user.modal.newPasswordHint')}>
          <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        </Field>
      </Modal>
    </>
  );
}
