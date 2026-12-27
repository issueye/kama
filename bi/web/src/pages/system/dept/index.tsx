/**
 * 部门管理（DOC-04 §3.18）：部门树的展示与增删改，左树右详情。
 * 用户经 sys_user.dept_id 归属部门；删除受双层保护——存在子部门（B0529）或部门下仍有用户（B0530）。
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { createDept, deleteDept, getDeptTree, updateDept } from '@/api/dept';
import { PageContainer, SplitBody, SplitPage, SplitPane, SplitToolbar } from 'chestnut';
import { StatusDot } from 'chestnut';
import {
  Button,
  confirm,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  NumberInput,
  Skeleton,
  Switch,
  Tree,
  toast,
  type TreeNodeData,
} from 'chestnut';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import type { FieldErrorsData } from '@/types/common';
import { PERM } from '@/types/permission';
import type { DeptNode, DeptSaveReq } from '@/types/dept';

/** 表单状态与保存请求体同构（parentId 由「新增子部门」入口或编辑目标带入） */
type DeptFormState = DeptSaveReq;

const EMPTY_FORM: DeptFormState = {
  parentId: 0,
  name: '',
  leader: '',
  phone: '',
  email: '',
  sort: 0,
  status: 1,
};

/** 在部门树中按 id 深度查找节点（找不到返回 null） */
function findNode(nodes: DeptNode[], id: number): DeptNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const hit = findNode(node.children, id);
    if (hit) return hit;
  }
  return null;
}

export default function DeptPage() {
  const perm = usePermission();
  const { t } = useTranslation('system');
  const { data, loading, error, run } = useRequest(() => getDeptTree(), { immediate: true });
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<DeptNode | null>(null);
  const [editor, setEditor] = useState<{ open: boolean; target: DeptNode | null; parentId: number } | null>(null);
  const [form, setForm] = useState<DeptFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // 选中节点可能来自上一轮数据，用 id 在最新树中找回，保证详情与树一致
  const current = useMemo(() => (selected && data ? findNode(data, selected.id) : null), [selected, data]);

  // 左栏树加载完成后默认选中首项（DOC-05 §6.4），右栏不停留在空态
  useEffect(() => {
    if (!data || data.length === 0) return;
    if (selected && findNode(data, selected.id)) return;
    const first = data[0];
    if (first) setSelected(first);
  }, [data, selected]);

  /** 展开路径搜索：返回含关键字的节点与其祖先（按名称 / 负责人匹配） */
  const treeNodes = useMemo((): TreeNodeData[] => {
    const kw = keyword.trim();
    const filter = (nodes: DeptNode[]): DeptNode[] => {
      if (!kw) return nodes;
      const hit = (n: DeptNode): DeptNode | null => {
        const children = n.children.map((c) => hit(c)).filter((c) => c !== null);
        const self = n.name.includes(kw) || n.leader.includes(kw);
        return self || children.length > 0 ? { ...n, children } : null;
      };
      return nodes.map((n) => hit(n)).filter((n) => n !== null);
    };
    const map = (nodes: DeptNode[]): TreeNodeData[] =>
      nodes.map((n) => ({
        id: n.id,
        label: n.name,
        extra: n.leader || undefined,
        icon: 'apartment',
        children: map(n.children),
      }));
    return map(filter(data ?? []));
  }, [data, keyword]);

  const openCreate = (parentId: number): void => {
    setForm({ ...EMPTY_FORM, parentId });
    setFieldErrors({});
    setEditor({ open: true, target: null, parentId });
  };

  const openEdit = (node: DeptNode): void => {
    setForm({
      parentId: node.parentId,
      name: node.name,
      leader: node.leader,
      phone: node.phone,
      email: node.email,
      sort: node.sort,
      status: node.status,
    });
    setFieldErrors({});
    setEditor({ open: true, target: node, parentId: node.parentId });
  };

  const submitEditor = async (): Promise<void> => {
    if (!editor) return;
    if (!form.name.trim()) {
      setFieldErrors({ name: t('validation.nameRequired', { ns: 'common' }) });
      return;
    }
    setSaving(true);
    try {
      if (editor.target) {
        await updateDept(editor.target.id, { ...form });
        toast.success(t('dept.toast.saved'));
      } else {
        await createDept({ ...form });
        toast.success(t('dept.toast.created'));
      }
      setEditor(null);
      setSelected(null);
      await run().catch(() => undefined);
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

  const removeNode = async (node: DeptNode): Promise<void> => {
    const ok = await confirm({
      title: t('dept.confirm.deleteTitle', { name: node.name }),
      content: t('dept.confirm.deleteContent'),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteDept(node.id);
      toast.success(t('dept.toast.deleted'));
      setSelected(null);
      await run().catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('messages.deleteFailed', { ns: 'common' }));
    }
  };

  return (
    <>
      <PageContainer
        title={t('dept.title')}
        description={t('dept.description')}
        padded={false}
        actions={
          perm.has(PERM.DEPT_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={() => openCreate(0)}>
              {t('dept.createRoot')}
            </Button>
          ) : undefined
        }
      >
        <SplitPage>
          {/* 左栏：部门树（compact 档：层级浅、内容短），顶栏查询 + 列内滚动 */}
          <SplitPane width="compact">
            <SplitToolbar>
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('dept.searchPlaceholder')}
                className="flex-1"
              />
            </SplitToolbar>
            <SplitBody className="p-2">
              {error ? (
                <ErrorState description={error.message} traceId={error.traceId} onRetry={() => void run().catch(() => undefined)} />
              ) : loading ? (
                <div className="space-y-2">
                  {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={String(i)} height={20} width={`${90 - i * 8}%`} />
                  ))}
                </div>
              ) : (
                <Tree
                  nodes={treeNodes}
                  checkable={false}
                  selectedId={selected?.id}
                  onSelect={(n) => setSelected(data ? findNode(data, Number(n.id)) : null)}
                  emptyText={t('dept.treeEmpty')}
                />
              )}
            </SplitBody>
          </SplitPane>

          {/* 右栏：部门详情（默认 main 档），顶栏标题 + 操作 */}
          <SplitPane>
            <SplitToolbar>
              {current ? (
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="truncate text-14 font-semibold text-ink">{current.name}</span>
                  <StatusDot tone={current.status === 1 ? 'success' : 'neutral'} text={current.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })} />
                </div>
              ) : null}
              {current ? (
                <div className="flex shrink-0 items-center gap-1">
                  {perm.has(PERM.DEPT_UPDATE) ? (
                    <Button size="sm" onClick={() => openEdit(current)}>
                      {t('actions.edit', { ns: 'common' })}
                    </Button>
                  ) : null}
                  {perm.has(PERM.DEPT_CREATE) ? (
                    <Button size="sm" variant="ghost" onClick={() => openCreate(current.id)}>
                      {t('dept.addChild')}
                    </Button>
                  ) : null}
                  {perm.has(PERM.DEPT_DELETE) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger hover:bg-danger/10"
                      onClick={() => void removeNode(current)}
                    >
                      {t('actions.delete', { ns: 'common' })}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </SplitToolbar>

            <SplitBody className="flex flex-col">
              {current ? (
                <dl className="space-y-2 text-13">
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('dept.detail.leader')}</dt>
                    <dd>{current.leader || '—'}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('dept.detail.phone')}</dt>
                    <dd>{current.phone || '—'}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('dept.detail.email')}</dt>
                    <dd>{current.email || '—'}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('dept.detail.sort')}</dt>
                    <dd>{current.sort}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('dept.detail.children')}</dt>
                    <dd>{current.children.length}</dd>
                  </div>
                </dl>
              ) : (
                <div className="flex flex-1 items-center justify-center">
                  <EmptyState
                    title={t('dept.empty.title')}
                    description={t('dept.empty.description')}
                    icon="apartment"
                    action={
                      perm.has(PERM.DEPT_CREATE) ? (
                        <Button variant="outline" size="sm" onClick={() => openCreate(0)}>
                          {t('dept.createRoot')}
                        </Button>
                      ) : undefined
                    }
                  />
                </div>
              )}
            </SplitBody>
          </SplitPane>
        </SplitPage>
      </PageContainer>

      {/* 新建 / 编辑部门 */}
      <Modal
        open={editor?.open ?? false}
        onClose={() => setEditor(null)}
        title={editor?.target ? t('dept.modal.editTitle', { name: editor.target.name }) : editor ? (editor.parentId === 0 ? t('dept.createRoot') : t('dept.addChild')) : ''}
        footer={
          <>
            <Button onClick={() => setEditor(null)}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={saving} onClick={() => void submitEditor()}>
              {t('actions.confirm', { ns: 'common' })}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label={t('fields.name', { ns: 'common' })} required error={fieldErrors.name} hint={t('dept.form.nameHint')}>
            <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} invalid={Boolean(fieldErrors.name)} />
          </Field>
          <Field label={t('dept.form.leader')} error={fieldErrors.leader}>
            <Input value={form.leader} onChange={(e) => setForm((f) => ({ ...f, leader: e.target.value }))} />
          </Field>
          <Field label={t('dept.form.phone')} error={fieldErrors.phone}>
            <Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
          </Field>
          <Field label={t('dept.form.email')} error={fieldErrors.email}>
            <Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          </Field>
          <Field label={t('fields.sort', { ns: 'common' })} hint={t('dept.form.sortHint')}>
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
        </div>
      </Modal>
    </>
  );
}
