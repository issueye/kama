/**
 * 用户管理视图：列表筛选 + 新建/编辑 + 启停 + 重置口令 + 删除
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Button,
  Checkbox,
  Field,
  Input,
  Modal,
  PageContainer,
  Pagination,
  SearchBar,
  SearchField,
  Select,
  StatusDot,
  Switch,
  Table,
  Tag,
  confirm,
  toast,
  type TableColumn,
} from 'chestnut';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import {
  createUser,
  deleteUser,
  listRoleOptions,
  listUsers,
  resetUserPassword,
  updateUser,
  updateUserStatus,
  type UserListReq,
  type RoleOption,
} from '@/api/admin';
import { useAuthStore } from '@/core/auth';
import type { SysUser } from '@/types/rbac';
import { PERM } from '@/types/permission';
import { formatDate } from '@/utils/format';
import { ApiError } from '@/core/http';

interface UserFormState {
  username: string;
  password: string;
  nickname: string;
  email: string;
  phone: string;
  status: number;
  roleIds: number[];
}

const EMPTY_FORM: UserFormState = {
  username: '',
  password: '',
  nickname: '',
  email: '',
  phone: '',
  status: 1,
  roleIds: [],
};

const STATUS_OPTIONS = [
  { value: '1', label: '启用' },
  { value: '0', label: '禁用' },
];

export function UserPage(): ReactNode {
  const perm = usePermission();
  const [query, setQuery] = useState<UserListReq>({ page: 1, pageSize: 20 });
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const { data, loading, error, run, refresh } = useRequest((q: UserListReq) => listUsers(q), { immediate: true });

  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([]);
  useEffect(() => {
    void listRoleOptions().then(setRoleOptions).catch(() => undefined);
  }, []);

  const currentUserId = useAuthStore((s) => s.user?.id);

  // 新建/编辑弹窗
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<SysUser | null>(null);
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // 重置密码弹窗
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [pwdTargetUser, setPwdTargetUser] = useState<SysUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [pwdSubmitting, setPwdSubmitting] = useState(false);

  const openCreateModal = (): void => {
    setEditingUser(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEditModal = (user: SysUser): void => {
    setEditingUser(user);
    setForm({
      username: user.username,
      password: '',
      nickname: user.nickname,
      email: user.email,
      phone: user.phone,
      status: user.status,
      roleIds: user.roles?.map((r) => r.id) ?? [],
    });
    setFieldErrors({});
    setModalOpen(true);
  };

  const openResetPwdModal = (user: SysUser): void => {
    setPwdTargetUser(user);
    setNewPassword('');
    setPwdModalOpen(true);
  };

  const handleSearch = (): void => {
    const next: UserListReq = {
      page: 1,
      pageSize: query.pageSize,
      keyword: keyword.trim() || undefined,
      status: statusFilter ? Number(statusFilter) : undefined,
    };
    setQuery(next);
    void run(next);
  };

  const handleResetSearch = (): void => {
    setKeyword('');
    setStatusFilter('');
    const next: UserListReq = { page: 1, pageSize: query.pageSize };
    setQuery(next);
    void run(next);
  };

  const handlePageChange = (page: number, pageSize: number): void => {
    const next: UserListReq = { ...query, page, pageSize };
    setQuery(next);
    void run(next);
  };

  const handleToggleStatus = async (user: SysUser): Promise<void> => {
    const nextStatus = user.status === 1 ? 0 : 1;
    const actionText = nextStatus === 1 ? '启用' : '禁用';
    const confirmed = await confirm({
      title: `${actionText}用户`,
      content: `确定要${actionText}用户 "${user.username}" 吗？`,
      danger: nextStatus === 0,
    });
    if (!confirmed) return;
    try {
      await updateUserStatus(user.id, nextStatus as 0 | 1);
      toast.success(`已${actionText}用户`);
      void refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : `${actionText}失败`);
    }
  };

  const handleDeleteUser = async (user: SysUser): Promise<void> => {
    const confirmed = await confirm({
      title: '删除用户',
      content: `确定要删除用户 "${user.username}" 吗？此操作无法撤销。`,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteUser(user.id);
      toast.success('用户已删除');
      void refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleSubmitForm = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setSubmitting(true);
    setFieldErrors({});
    try {
      if (editingUser) {
        await updateUser(editingUser.id, {
          nickname: form.nickname.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          roleIds: form.roleIds,
          status: form.status,
        });
        toast.success('用户信息已更新');
      } else {
        if (!form.username.trim() || !form.password) {
          toast.error('请填写用户名与初始密码');
          setSubmitting(false);
          return;
        }
        await createUser({
          username: form.username.trim(),
          password: form.password,
          nickname: form.nickname.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          roleIds: form.roleIds,
          status: form.status,
        });
        toast.success('用户创建成功');
      }
      setModalOpen(false);
      void refresh();
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        const fe = (err.data as { fieldErrors?: Record<string, string> } | undefined)?.fieldErrors;
        if (fe) setFieldErrors(fe);
        else toast.error(err.message);
      } else {
        toast.error('保存失败');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!pwdTargetUser || !newPassword) {
      toast.error('请输入新密码');
      return;
    }
    if (newPassword.length < 8) {
      toast.error('新密码长度不能少于 8 位');
      return;
    }
    setPwdSubmitting(true);
    try {
      await resetUserPassword(pwdTargetUser.id, newPassword);
      toast.success(`用户 "${pwdTargetUser.username}" 密码已重置`);
      setPwdModalOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '重置密码失败');
    } finally {
      setPwdSubmitting(false);
    }
  };

  const columns = useMemo<TableColumn<SysUser>[]>(
    () => [
      { key: 'id', title: 'ID', dataIndex: 'id', width: 80 },
      {
        key: 'username',
        title: '用户名',
        dataIndex: 'username',
        render: (row) => (
          <span className="font-medium text-ink">
            {row.username}
            {row.id === currentUserId ? (
              <Tag tone="brand" size="sm" className="ml-2">
                当前账号
              </Tag>
            ) : null}
          </span>
        ),
      },
      {
        key: 'nickname',
        title: '昵称',
        dataIndex: 'nickname',
        render: (row) => row.nickname || '-',
      },
      {
        key: 'roles',
        title: '角色',
        dataIndex: 'roles',
        render: (row) =>
          row.roles && row.roles.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {row.roles.map((r) => (
                <Tag key={r.id} tone="neutral" size="sm">
                  {r.name}
                </Tag>
              ))}
            </div>
          ) : (
            <span className="text-ink-dis">-</span>
          ),
      },
      {
        key: 'status',
        title: '状态',
        dataIndex: 'status',
        width: 100,
        render: (row) =>
          row.status === 1 ? (
            <StatusDot tone="success" text="启用" />
          ) : (
            <StatusDot tone="neutral" text="禁用" />
          ),
      },
      {
        key: 'createdAt',
        title: '创建时间',
        dataIndex: 'createdAt',
        width: 160,
        render: (row) => formatDate(row.createdAt, 'datetime'),
      },
      {
        key: 'actions',
        title: '操作',
        width: 220,
        render: (row) => (
          <div className="flex items-center gap-1.5">
            {perm.has(PERM.USER_UPDATE) && (
              <Button variant="ghost" size="sm" onClick={() => openEditModal(row)}>
                编辑
              </Button>
            )}
            {perm.has(PERM.USER_STATUS) && row.id !== currentUserId && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleToggleStatus(row)}
              >
                {row.status === 1 ? '禁用' : '启用'}
              </Button>
            )}
            {perm.has(PERM.USER_RESET_PWD) && (
              <Button variant="ghost" size="sm" onClick={() => openResetPwdModal(row)}>
                重置密码
              </Button>
            )}
            {perm.has(PERM.USER_DELETE) && row.id !== currentUserId && (
              <Button
                variant="ghost"
                size="sm"
                className="text-danger hover:text-danger"
                onClick={() => void handleDeleteUser(row)}
              >
                删除
              </Button>
            )}
          </div>
        ),
      },
    ],
    [perm, currentUserId],
  );

  return (
    <PageContainer
      title="用户管理"
      description="管理系统平台用户、权限角色绑定与账号可用状态"
      icon="user"
      actions={
        perm.has(PERM.USER_CREATE) && (
          <Button variant="primary" icon="plus" onClick={openCreateModal}>
            新建用户
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <SearchBar onSearch={handleSearch} onReset={handleResetSearch}>
          <SearchField label="搜索">
            <Input
              placeholder="用户名 / 昵称 / 邮箱"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
          </SearchField>
          <SearchField label="状态">
            <Select
              options={[{ value: '', label: '全部状态' }, ...STATUS_OPTIONS]}
              value={statusFilter}
              onChange={(v) => setStatusFilter(String(v))}
            />
          </SearchField>
        </SearchBar>

        <Table
          columns={columns}
          dataSource={data?.items ?? []}
          rowKey={(row) => row.id}
          loading={loading}
          emptyText={error ? '加载失败' : '暂无用户数据'}
        />

        {data && data.total > 0 ? (
          <div className="flex justify-end pt-2">
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onChange={handlePageChange}
            />
          </div>
        ) : null}
      </div>

      {/* 创建 / 编辑用户弹窗 */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUser ? `编辑用户: ${editingUser.username}` : '新建用户'}
        width="md"
      >
        <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmitForm(e)}>
          {!editingUser && (
            <>
              <Field name="username" label="用户名" required error={fieldErrors.username} hint="创建后不可更改">
                <Input
                  name="username"
                  value={form.username}
                  placeholder="请输入用户名"
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                />
              </Field>
              <Field name="password" label="初始密码" required error={fieldErrors.password} hint="至少 8 位，包含字母与数字">
                <Input
                  name="password"
                  type="password"
                  value={form.password}
                  placeholder="请输入初始密码"
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
              </Field>
            </>
          )}

          <Field name="nickname" label="用户昵称" error={fieldErrors.nickname}>
            <Input
              name="nickname"
              value={form.nickname}
              placeholder="请输入昵称"
              onChange={(e) => setForm({ ...form, nickname: e.target.value })}
            />
          </Field>

          <Field name="email" label="电子邮箱" error={fieldErrors.email}>
            <Input
              name="email"
              type="email"
              value={form.email}
              placeholder="user@example.com"
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </Field>

          <Field name="phone" label="手机号码" error={fieldErrors.phone}>
            <Input
              name="phone"
              value={form.phone}
              placeholder="请输入手机号"
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </Field>

          <Field name="roles" label="角色授权">
            <div className="flex flex-wrap gap-4 pt-1">
              {roleOptions.map((role) => (
                <Checkbox
                  key={role.id}
                  label={role.name}
                  checked={form.roleIds.includes(role.id)}
                  onChange={(checked) => {
                    const next = checked
                      ? [...form.roleIds, role.id]
                      : form.roleIds.filter((id) => id !== role.id);
                    setForm({ ...form, roleIds: next });
                  }}
                />
              ))}
            </div>
          </Field>

          <Field name="status" label="账号状态">
            <Switch
              checked={form.status === 1}
              onChange={(checked) => setForm({ ...form, status: checked ? 1 : 0 })}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="default" onClick={() => setModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              保存
            </Button>
          </div>
        </form>
      </Modal>

      {/* 重置密码弹窗 */}
      <Modal
        open={pwdModalOpen}
        onClose={() => setPwdModalOpen(false)}
        title={`重置密码: ${pwdTargetUser?.username}`}
        width="sm"
      >
        <form className="flex flex-col gap-4" onSubmit={(e) => void handleResetPassword(e)}>
          <Field name="newPassword" label="新密码" required hint="至少 8 位，包含字母与数字">
            <Input
              type="password"
              name="newPassword"
              value={newPassword}
              placeholder="请输入新密码"
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="default" onClick={() => setPwdModalOpen(false)}>
              取消
            </Button>
            <Button type="submit" variant="primary" loading={pwdSubmitting}>
              重置密码
            </Button>
          </div>
        </form>
      </Modal>
    </PageContainer>
  );
}

export default UserPage;
