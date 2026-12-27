/**
 * F05c 权限管理（DOC-04 §3.4）：权限树的展示与节点增删改。
 * 左树右详情：选中节点看详情，支持新增子节点与新建顶级节点；
 * 树数据与授权树、菜单渲染同源（PermissionNode），前端不自建权限结构。
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/http';
import { createPermission, deletePermission, getPermissionTree, updatePermission } from '@/api/permission';
import { PageContainer, SplitBody, SplitPage, SplitPane, SplitToolbar } from 'chestnut';
import { StatusDot } from 'chestnut';
import {
  Button,
  confirm,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  IconPicker,
  Input,
  Modal,
  NumberInput,
  Select,
  Skeleton,
  Tag,
  Tree,
  toast,
  type SelectOption,
  type TreeNodeData,
} from 'chestnut';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import type { FieldErrorsData } from '@/types/common';
import { PERM } from '@/types/permission';
import type { PermissionNode, PermissionType } from '@/types/rbac';

interface PermFormState {
  parentId: number;
  name: string;
  code: string;
  type: PermissionType;
  route: string;
  icon: string;
  sort: number;
}

const TYPE_TAG: Record<PermissionType, 'brand' | 'success' | 'info'> = {
  catalog: 'brand',
  menu: 'success',
  action: 'info',
};

/** 展开路径搜索：返回含关键字的节点与其祖先 id 集合 */
function filterTree(nodes: PermissionNode[], keyword: string): PermissionNode[] {
  if (!keyword) return nodes;
  const hit = (n: PermissionNode): PermissionNode | null => {
    const children = n.children.map((c) => hit(c)).filter((c) => c !== null);
    const self =
      n.name.includes(keyword) || n.code.includes(keyword) || n.route.includes(keyword);
    return self || children.length > 0 ? { ...n, children } : null;
  };
  return nodes.map((n) => hit(n)).filter((n) => n !== null);
}

/** 在权限树中按 id 深度查找节点（找不到返回 null） */
function findNode(nodes: PermissionNode[], id: number): PermissionNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const hit = findNode(node.children, id);
    if (hit) return hit;
  }
  return null;
}

export default function PermissionPage() {
  const perm = usePermission();
  const { t } = useTranslation('system');
  const typeOptions: SelectOption<PermissionType>[] = [
    { value: 'catalog', label: t('permission.type.catalog') },
    { value: 'menu', label: t('permission.type.menu') },
    { value: 'action', label: t('permission.type.action') },
  ];
  const { data, loading, error, run } = useRequest(() => getPermissionTree(), { immediate: true });
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<PermissionNode | null>(null);
  const [editor, setEditor] = useState<{ open: boolean; target: PermissionNode | null; parentId: number } | null>(null);
  const [form, setForm] = useState<PermFormState>({ parentId: 0, name: '', code: '', type: 'menu', route: '', icon: '', sort: 0 });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // 选中节点可能来自上一轮数据，用 id 在最新树中找回，保证详情与树一致
  const current = useMemo(
    () => (selected && data ? findNode(data.tree, selected.id) : null),
    [selected, data],
  );

  // 左栏树加载完成后默认选中首项（DOC-05 §6.4），右栏不停留在空态
  useEffect(() => {
    const roots = data?.tree;
    if (!roots || roots.length === 0) return;
    if (selected && findNode(roots, selected.id)) return;
    const first = roots[0];
    if (first) setSelected(first);
  }, [data, selected]);

  const treeNodes = useMemo((): TreeNodeData[] => {
    const map = (nodes: PermissionNode[]): TreeNodeData[] =>
      nodes.map((n) => ({
        id: n.id,
        label: n.name,
        extra: n.code,
        icon: n.type === 'catalog' ? 'menu' : n.type === 'menu' ? 'dashboard' : 'check',
        children: map(n.children),
      }));
    return map(filterTree(data?.tree ?? [], keyword.trim()));
  }, [data, keyword]);

  const openCreate = (parentId: number): void => {
    setForm({ parentId, name: '', code: '', type: parentId === 0 ? 'catalog' : 'menu', route: '', icon: '', sort: 0 });
    setFieldErrors({});
    setEditor({ open: true, target: null, parentId });
  };

  const openEdit = (node: PermissionNode): void => {
    setForm({ parentId: node.parentId, name: node.name, code: node.code, type: node.type, route: node.route, icon: node.icon, sort: node.sort });
    setFieldErrors({});
    setEditor({ open: true, target: node, parentId: node.parentId });
  };

  const submitEditor = async (): Promise<void> => {
    if (!editor) return;
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = t('validation.nameRequired', { ns: 'common' });
    if (!form.code.trim()) errs.code = t('validation.codeRequired', { ns: 'common' });
    if (form.type === 'menu' && !form.route.trim()) errs.route = t('permission.validation.routeRequired');
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        parentId: form.parentId,
        name: form.name,
        code: form.code,
        type: form.type,
        route: form.type === 'menu' ? form.route : '',
        icon: form.icon,
        sort: form.sort,
      };
      if (editor.target) {
        await updatePermission(editor.target.id, payload);
        toast.success(t('permission.toast.saved'));
      } else {
        await createPermission(payload);
        toast.success(t('permission.toast.created'));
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

  const removeNode = async (node: PermissionNode): Promise<void> => {
    const ok = await confirm({
      title: t('permission.confirm.deleteTitle', { name: node.name }),
      content: t('permission.confirm.deleteContent', { code: node.code }),
      okText: t('actions.delete', { ns: 'common' }),
      danger: true,
    });
    if (!ok) return;
    try {
      await deletePermission(node.id);
      toast.success(t('permission.toast.deleted'));
      setSelected(null);
      await run().catch(() => undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('messages.deleteFailed', { ns: 'common' }));
    }
  };

  return (
    <>
      <PageContainer
        title={t('permission.title')}
        description={t('permission.description')}
        padded={false}
        actions={
          perm.has(PERM.PERMISSION_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={() => openCreate(0)}>
              {t('permission.createRoot')}
            </Button>
          ) : undefined
        }
      >
        <SplitPage>
          {/* 左栏：权限树（medium 档：名称与权限编码并存、层级深），顶栏查询 + 列内滚动 */}
          <SplitPane width="medium">
            <SplitToolbar>
              <Input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('permission.searchPlaceholder')}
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
                  onSelect={(n) => setSelected(data ? findNode(data.tree, Number(n.id)) : null)}
                  emptyText={t('permission.treeEmpty')}
                />
              )}
            </SplitBody>
          </SplitPane>

          {/* 右栏：权限节点详情（默认 main 档），顶栏标题 + 操作 */}
          <SplitPane>
            <SplitToolbar>
              {current ? (
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="truncate text-14 font-semibold text-ink">{current.name}</span>
                  <Tag tone={TYPE_TAG[current.type]}>
                    {typeOptions.find((opt) => opt.value === current.type)?.label ?? current.type}
                  </Tag>
                </div>
              ) : null}
              {current ? (
                <div className="flex shrink-0 items-center gap-1">
                  {perm.has(PERM.PERMISSION_UPDATE) ? (
                    <Button size="sm" onClick={() => openEdit(current)}>
                      {t('actions.edit', { ns: 'common' })}
                    </Button>
                  ) : null}
                  {perm.has(PERM.PERMISSION_CREATE) ? (
                    <Button size="sm" variant="ghost" onClick={() => openCreate(current.id)}>
                      {t('permission.addChild')}
                    </Button>
                  ) : null}
                  {perm.has(PERM.PERMISSION_DELETE) ? (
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
                    <dt className="w-16 shrink-0 text-ink-3">{t('fields.code', { ns: 'common' })}</dt>
                    <dd className="font-mono">{current.code}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('permission.detail.route')}</dt>
                    <dd className="font-mono">{current.route || '—'}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('permission.detail.icon')}</dt>
                    <dd className="flex min-w-0 items-center gap-1.5">
                      {current.icon ? (
                        <>
                          <Icon name={current.icon} size={14} className="shrink-0 text-ink-2" />
                          <span className="truncate font-mono">{current.icon}</span>
                        </>
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('fields.sort', { ns: 'common' })}</dt>
                    <dd>{current.sort}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-ink-3">{t('fields.status', { ns: 'common' })}</dt>
                    <dd>
                      <StatusDot tone={current.status === 1 ? 'success' : 'neutral'} text={current.status === 1 ? t('state.enabled', { ns: 'common' }) : t('state.disabled', { ns: 'common' })} />
                    </dd>
                  </div>
                </dl>
              ) : (
                <div className="flex flex-1 items-center justify-center">
                  <EmptyState
                    title={t('permission.empty.title')}
                    description={t('permission.empty.description')}
                    icon="permission"
                    action={
                      perm.has(PERM.PERMISSION_CREATE) ? (
                        <Button variant="outline" size="sm" onClick={() => openCreate(0)}>
                          {t('permission.createRoot')}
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

      {/* 新建 / 编辑节点 */}
      <Modal
        open={editor?.open ?? false}
        onClose={() => setEditor(null)}
        title={editor?.target ? t('permission.modal.editTitle', { name: editor.target.name }) : editor ? (editor.parentId === 0 ? t('permission.createRoot') : t('permission.addChild')) : ''}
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
          <Field label={t('permission.form.type')} required>
            <Select
              options={typeOptions}
              value={form.type}
              onChange={(v) => setForm((f) => ({ ...f, type: (v || 'menu') as PermissionType }))}
            />
          </Field>
          <Field label={t('fields.name', { ns: 'common' })} required error={fieldErrors.name}>
            <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} invalid={Boolean(fieldErrors.name)} />
          </Field>
          <Field label={t('fields.code', { ns: 'common' })} required error={fieldErrors.code} hint={t('permission.form.codeHint')} className="col-span-2">
            <Input value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} className="font-mono" invalid={Boolean(fieldErrors.code)} />
          </Field>
          {form.type === 'menu' ? (
            <Field label={t('permission.form.route')} required error={fieldErrors.route} hint={t('permission.form.routeHint')} className="col-span-2">
              <Input value={form.route} onChange={(e) => setForm((f) => ({ ...f, route: e.target.value }))} className="font-mono" invalid={Boolean(fieldErrors.route)} />
            </Field>
          ) : null}
          <Field label={t('permission.form.icon')} hint={t('permission.form.iconHint')}>
            <IconPicker name="icon" value={form.icon} onChange={(v) => setForm((f) => ({ ...f, icon: v }))} />
          </Field>
          <Field label={t('fields.sort', { ns: 'common' })} hint={t('permission.form.sortHint')}>
            <NumberInput value={form.sort} onChange={(v) => setForm((f) => ({ ...f, sort: v ?? 0 }))} />
          </Field>
        </div>
      </Modal>
    </>
  );
}
