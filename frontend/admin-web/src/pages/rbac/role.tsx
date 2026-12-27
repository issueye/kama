/**
 * 角色管理视图：列表筛选 + 新建/编辑 + 角色权限分配（树形勾选）+ 删除
 */
import { useMemo, useState, type ReactNode } from 'react';
import {
  Button,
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
  Tree,
  confirm,
  toast,
  type TableColumn,
  type TreeNodeData,
} from 'chestnut';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import {
  createRole,
  deleteRole,
  getPermissionTree,
  getRolePermissions,
  grantRolePermissions,
  listRoles,
  updateRole,
  type RoleListReq,
} from '@/api/admin';
import type { PermissionNode, SysRole } from '@/types/rbac';
import { PERM } from '@/types/permission';
import { formatDate } from '@/utils/format';

interface RoleFormState {
  name: string;
  code: string;
  description: string;
  status: number;
}

const EMPTY_FORM: RoleFormState = {
  name: '',
  code: '',
  description: '',
  status: 1,
};

export function RolePage(): ReactNode {
  const perm = usePermission();
  const [query, setQuery] = useState<RoleListReq>({ page: 1, pageSize: 20 });
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const { data, loading, error, run, refresh } = useRequest((q: RoleListReq) => listRoles(q), { immediate: true });

  // 角色新建/编辑
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<SysRole | null>(null);
  const [form, setForm] = useState<RoleFormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);

  // 授权抽屉/弹窗
  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantingRole, setGrantingRole] = useState<SysRole | null>(null);
  const [permissionTree, setPermissionTree] = useState<PermissionNode[]>([]);
  const [checkedPermIds, setCheckedPermIds] = useState<Array<string | number>>([]);
  const [loadingPerms, setLoadingPerms] = useState(false);
  const [savingPerms, setSavingPerms] = useState(false);

  const openCreateModal = (): void => {
    setEditingRole(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (role: SysRole): void => {
    setEditingRole(role);
    setForm({
      name: role.name,
      code: role.code,
      description: role.description,
      status: role.status,
    });
    setModalOpen(true);
  };

  const openGrantModal = async (role: SysRole): Promise<void> => {
    setGrantingRole(role);
    setGrantModalOpen(true);
    setLoadingPerms(true);
    try {
      const [treeRes, permRes] = await Promise.all([
        getPermissionTree(),
        getRolePermissions(role.id),
      ]);
      setPermissionTree(treeRes.tree || []);
      setCheckedPermIds(permRes.permissionIds || []);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '加载权限数据失败');
    } finally {
      setLoadingPerms(false);
    }
  };

  const handleSearch = (): void => {
    const next: RoleListReq = {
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
    const next: RoleListReq = { page: 1, pageSize: query.pageSize };
    setQuery(next);
    void run(next);
  };

  const handlePageChange = (page: number, pageSize: number): void => {
    const next: RoleListReq = { ...query, page, pageSize };
    setQuery(next);
    void run(next);
  };

  const handleDeleteRole = async (role: SysRole): Promise<void> => {
    const confirmed = await confirm({
      title: '删除角色',
      content: `确定要删除角色 "${role.name}" 吗？此操作无法撤销。`,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await deleteRole(role.id);
      toast.success('角色已删除');
      void refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleSubmitForm = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('请填写角色名称');
      return;
    }
    setSubmitting(true);
    try {
      if (editingRole) {
        await updateRole(editingRole.id, {
          name: form.name.trim(),
          description: form.description.trim(),
          status: form.status,
        });
        toast.success('角色已更新');
      } else {
        if (!form.code.trim()) {
          toast.error('请填写角色编码');
          setSubmitting(false);
          return;
        }
        await createRole({
          name: form.name.trim(),
          code: form.code.trim(),
          description: form.description.trim(),
          status: form.status,
        });
        toast.success('角色已创建');
      }
      setModalOpen(false);
      void refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePermissions = async (): Promise<void> => {
    if (!grantingRole) return;
    setSavingPerms(true);
    try {
      const ids = checkedPermIds.map((id) => Number(id));
      await grantRolePermissions(grantingRole.id, ids);
      toast.success('角色权限配置已保存');
      setGrantModalOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '授权失败');
    } finally {
      setSavingPerms(false);
    }
  };

  const convertTreeNodes = (nodes: PermissionNode[]): TreeNodeData[] =>
    nodes.map((node) => ({
      id: node.id,
      label: node.name,
      extra: <span className="font-mono text-11 text-ink-3">({node.code})</span>,
      icon: node.icon || (node.type === 'catalog' ? 'folder' : node.type === 'menu' ? 'menu' : 'check'),
      children: node.children && node.children.length > 0 ? convertTreeNodes(node.children) : undefined,
    }));

  const treeNodes = useMemo(() => convertTreeNodes(permissionTree), [permissionTree]);

  const columns = useMemo<TableColumn<SysRole>[]>(
    () => [
      { key: 'id', title: 'ID', dataIndex: 'id', width: 80 },
      { key: 'name', title: '角色名称', dataIndex: 'name', width: 180 },
      {
        key: 'code',
        title: '角色标识',
        dataIndex: 'code',
        width: 180,
        render: (row) => <span className="font-mono text-ink-brand">{row.code}</span>,
      },
      { key: 'description', title: '描述', dataIndex: 'description' },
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
        width: 180,
        render: (row) => (
          <div className="flex items-center gap-1.5">
            {perm.has(PERM.ROLE_GRANT) && (
              <Button variant="ghost" size="sm" onClick={() => void openGrantModal(row)}>
                授权
              </Button>
            )}
            {perm.has(PERM.ROLE_UPDATE) && (
              <Button variant="ghost" size="sm" onClick={() => openEditModal(row)}>
                编辑
              </Button>
            )}
            {perm.has(PERM.ROLE_DELETE) && row.code !== 'admin' && (
              <Button
                variant="ghost"
                size="sm"
                className="text-danger hover:text-danger"
                onClick={() => void handleDeleteRole(row)}
              >
                删除
              </Button>
            )}
          </div>
        ),
      },
    ],
    [perm],
  );

  return (
    <PageContainer
      title="角色管理"
      description="管理系统安全角色定义与其关联的功能菜单与操作权限"
      icon="lock"
      actions={
        perm.has(PERM.ROLE_CREATE) && (
          <Button variant="primary" icon="plus" onClick={openCreateModal}>
            新建角色
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <SearchBar onSearch={handleSearch} onReset={handleResetSearch}>
          <SearchField label="搜索">
            <Input
              placeholder="角色名称 / 编码"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            />
          </SearchField>
          <SearchField label="状态">
            <Select
              options={[
                { value: '', label: '全部状态' },
                { value: '1', label: '启用' },
                { value: '0', label: '禁用' },
              ]}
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
          emptyText={error ? '加载失败' : '暂无角色数据'}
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

      {/* 创建 / 编辑角色弹窗 */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingRole ? `编辑角色: ${editingRole.name}` : '新建角色'}
        width="sm"
      >
        <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmitForm(e)}>
          <Field name="name" label="角色名称" required>
            <Input
              name="name"
              value={form.name}
              placeholder="如：业务主管"
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </Field>

          <Field name="code" label="角色编码" required hint="建议使用全小写英文字母">
            <Input
              name="code"
              disabled={Boolean(editingRole)}
              value={form.code}
              placeholder="如：manager"
              onChange={(e) => setForm({ ...form, code: e.target.value })}
            />
          </Field>

          <Field name="description" label="角色描述">
            <Input
              name="description"
              value={form.description}
              placeholder="说明角色的主要职责与权限边界"
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>

          <Field name="status" label="状态">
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

      {/* 角色授权弹窗 */}
      <Modal
        open={grantModalOpen}
        onClose={() => setGrantModalOpen(false)}
        title={`分配权限: ${grantingRole?.name ?? ''}`}
        width="md"
      >
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-1">
          {loadingPerms ? (
            <div className="py-12 text-center text-13 text-ink-3">正在加载权限树…</div>
          ) : (
            <Tree
              nodes={treeNodes}
              checkedIds={checkedPermIds}
              onCheckedChange={setCheckedPermIds}
              checkable
              defaultExpandedAll
            />
          )}
        </div>
        <div className="flex justify-end gap-2 pt-4">
          <Button variant="default" onClick={() => setGrantModalOpen(false)}>
            取消
          </Button>
          <Button
            type="button"
            variant="primary"
            loading={savingPerms}
            onClick={() => void handleSavePermissions()}
          >
            保存权限
          </Button>
        </div>
      </Modal>
    </PageContainer>
  );
}

export default RolePage;
