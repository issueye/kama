/**
 * 客户管理：列表筛选 + 新建 / 编辑弹窗 + 删除。
 * 客户是可选主数据：签发时选中客户只是带入「授权对象」快照；有授权引用的客户不能删除。按钮显隐按 PERM.customer:* 收敛。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePermission } from '@aluka/admin-web';
import {
  Button,
  ErrorState,
  Field,
  Input,
  Modal,
  Pagination,
  SearchBar,
  SearchField,
  Table,
  Textarea,
  toast,
  confirm,
  type TableColumn,
} from 'chestnut';
import { PageHeader } from 'chestnut';
import { useRequest } from '@/hooks/useRequest';
import { createCustomer, deleteCustomer, listCustomers, updateCustomer, type CustomerListReq } from '@/api/admin';
import type { Customer, CustomerReq } from '@/types/admin';
import { PERM } from '@/types/permission';

const EMPTY_FORM: CustomerReq = { name: '', contact: '', phone: '', email: '', remark: '' };

export default function CustomerPage(): ReactNode {
  const perm = usePermission();
  const [query, setQuery] = useState<CustomerListReq>({ page: 1, pageSize: 20 });
  const [keyword, setKeyword] = useState('');
  const { data, loading, error, run } = useRequest((q: CustomerListReq) => listCustomers(q));

  const [editor, setEditor] = useState<{ open: boolean; target: Customer | null }>({ open: false, target: null });

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  const applySearch = (): void => {
    setQuery((q) => ({ ...q, page: 1, keyword: keyword.trim() || undefined }));
  };
  const resetSearch = (): void => {
    setKeyword('');
    setQuery((q) => ({ page: 1, pageSize: q.pageSize }));
  };

  const handleDelete = async (row: Customer): Promise<void> => {
    const ok = await confirm({
      title: '删除客户',
      content: `确定删除客户 ${row.name}？已有授权记录引用时将拒绝删除。`,
      okText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteCustomer(row.id);
      toast.success('已删除');
      void run(query).catch(() => undefined);
    } catch {
      /* http 拦截器已 toast */
    }
  };

  const columns: TableColumn<Customer>[] = useMemo(
    () => [
      { key: 'name', title: '客户名称', ellipsis: true, render: (row) => <span className="text-ink">{row.name}</span> },
      { key: 'contact', title: '联系人', width: 110, render: (row) => <span className="text-ink-2">{row.contact || '—'}</span> },
      { key: 'phone', title: '电话', width: 140, render: (row) => <span className="text-ink-2">{row.phone || '—'}</span> },
      { key: 'email', title: '邮箱', width: 200, ellipsis: true, render: (row) => <span className="text-ink-2">{row.email || '—'}</span> },
      { key: 'licenses', title: '授权数', width: 90, align: 'right', render: (row) => <span className="tabular">{row.licenseCount}</span> },
      { key: 'remark', title: '备注', ellipsis: true, render: (row) => <span className="text-ink-3">{row.remark || '—'}</span> },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        width: 140,
        render: (row) => (
          <div className="flex items-center justify-end gap-1">
            {perm.has(PERM.CUSTOMER_UPDATE) ? (
              <Button variant="ghost" size="sm" onClick={() => setEditor({ open: true, target: row })}>
                编辑
              </Button>
            ) : null}
            {perm.has(PERM.CUSTOMER_DELETE) ? (
              <Button variant="ghost" size="sm" className="text-danger hover:bg-danger-bg" onClick={() => void handleDelete(row)}>
                删除
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [perm, query],
  );

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <PageHeader
        title="客户管理"
        description="维护被授权方信息，签发时可选择客户带入授权对象"
        icon="users"
        actions={
          perm.has(PERM.CUSTOMER_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={() => setEditor({ open: true, target: null })}>
              新建客户
            </Button>
          ) : null
        }
      />

      <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
        <SearchField label="关键字">
          <Input size="sm" className="w-52" placeholder="客户名称 / 联系人" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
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
          emptyText="还没有客户"
          emptyDescription="客户是可选信息，签发时也可以直接填写授权对象"
          footer={
            data ? (
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={(page, pageSize) => setQuery((q) => ({ ...q, page, pageSize }))} />
            ) : null
          }
        />
      )}

      <CustomerEditor
        open={editor.open}
        target={editor.target}
        onClose={() => setEditor({ open: false, target: null })}
        onSaved={() => {
          setEditor({ open: false, target: null });
          void run(query).catch(() => undefined);
        }}
      />
    </div>
  );
}

/* ================= 新建 / 编辑弹窗 ================= */

function CustomerEditor({ open, target, onClose, onSaved }: { open: boolean; target: Customer | null; onClose: () => void; onSaved: () => void }): ReactNode {
  const [form, setForm] = useState<CustomerReq>(EMPTY_FORM);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(
      target
        ? { name: target.name, contact: target.contact, phone: target.phone, email: target.email, remark: target.remark }
        : EMPTY_FORM,
    );
    setError('');
  }, [open, target]);

  const patch = (p: Partial<CustomerReq>): void => setForm((f) => ({ ...f, ...p }));

  const submit = async (): Promise<void> => {
    if (!form.name.trim()) {
      setError('请填写客户名称');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (target) {
        await updateCustomer(target.id, form);
        toast.success('已保存');
      } else {
        await createCustomer(form);
        toast.success(`已新建客户 ${form.name.trim()}`);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={target ? `编辑客户 · ${target.name}` : '新建客户'}
      maskClosable={false}
      footer={
        <>
          <Button variant="default" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" icon="check" loading={saving} onClick={() => void submit()}>
            保存
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field name="name" label="客户名称" required error={error || undefined}>
          <Input name="name" value={form.name} onChange={(e) => patch({ name: e.target.value })} placeholder="如：杭州云启科技有限公司" maxLength={128} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field name="contact" label="联系人">
            <Input name="contact" value={form.contact} onChange={(e) => patch({ contact: e.target.value })} maxLength={64} />
          </Field>
          <Field name="phone" label="电话">
            <Input name="phone" value={form.phone} onChange={(e) => patch({ phone: e.target.value })} maxLength={32} />
          </Field>
        </div>
        <Field name="email" label="邮箱">
          <Input name="email" type="email" value={form.email} onChange={(e) => patch({ email: e.target.value })} maxLength={128} />
        </Field>
        <Field name="remark" label="备注" hint="选填">
          <Textarea name="remark" rows={2} value={form.remark} onChange={(e) => patch({ remark: e.target.value })} maxLength={255} />
        </Field>
        {error ? (
          <p role="alert" className="flex items-start gap-2 rounded border border-danger-border bg-danger-bg px-3 py-2 text-13 text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
