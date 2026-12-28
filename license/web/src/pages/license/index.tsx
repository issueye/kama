/**
 * 授权管理：列表筛选（产品 / 状态 / 关键字）+ 签发弹窗（表单由所选产品的注册文件驱动）+
 * 详情抽屉（原文 / 下载 / 复核验签 / 撤销 / 恢复）+ 删除。
 *
 * 产品简表（GET /api/products/options）一次取齐：筛选下拉、列表的版本名翻译、详情抽屉与签发表单
 * 都从它拿注册文件，不依赖 product:list。按钮显隐按 PERM.license:* 收敛，无权限的操作不渲染。
 * 操作列按 DOC-05 §9.4：行内 ≤ 3 条文字链，其余进「更多」，危险项恒排最后。
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePermission } from '@aluka/admin-web';
import { formatDate } from '@aluka/admin-web';
import {
  Button,
  Checkbox,
  Drawer,
  Dropdown,
  DropdownTrigger,
  ErrorState,
  Field,
  Input,
  Modal,
  Pagination,
  Radio,
  SearchBar,
  SearchField,
  Select,
  Spinner,
  Table,
  Tag,
  Textarea,
  toast,
  confirm,
  type TableColumn,
} from 'chestnut';
import { PageHeader } from 'chestnut';
import { useRequest } from '@/hooks/useRequest';
import {
  deleteLicense,
  downloadLicense,
  getLicense,
  listCustomerOptions,
  listLicenses,
  listProductOptions,
  restoreLicense,
  revokeLicense,
  signLicense,
  verifyLicense,
  type LicenseListReq,
} from '@/api/admin';
import type { CustomerOption, LicenseDetail, LicenseSummary, ProductOption, Registry } from '@/types/admin';
import { PERM } from '@/types/permission';
import { LicenseExpiry } from '@/pages/license/Expiry';
import {
  EditionTag,
  editionFeatures,
  editionOptions,
  editionPreset,
  featureKeys,
  featureLabel,
  formatFeatures,
  formatLimit,
  formatQuotas,
  LicenseStatusTag,
  quotaKeys,
  quotaLabel,
} from '@/pages/shared';

const STATUS_OPTIONS = [
  { value: 'active', label: '有效' },
  { value: 'revoked', label: '已撤销' },
];

export default function LicensePage(): ReactNode {
  const perm = usePermission();
  const [query, setQuery] = useState<LicenseListReq>({ page: 1, pageSize: 20 });
  const [keyword, setKeyword] = useState('');
  const [system, setSystem] = useState('');
  const [status, setStatus] = useState('');
  const { data, loading, error, run, refresh } = useRequest((q: LicenseListReq) => listLicenses(q));
  const productsReq = useRequest(() => listProductOptions());
  const products = productsReq.data ?? [];

  const [detail, setDetail] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
  const [signOpen, setSignOpen] = useState(false);

  useEffect(() => {
    void productsReq.run().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  /** 按产品编码取注册文件（版本名 / 配额 / 功能的字典）；产品被删或注册文件损坏时为 null */
  const registryOf = useCallback((code: string): Registry | null => products.find((p) => p.code === code)?.registry ?? null, [products]);

  const applySearch = (): void => {
    setQuery((q) => ({
      ...q,
      page: 1,
      keyword: keyword.trim() || undefined,
      system: system || undefined,
      status: (status || undefined) as LicenseListReq['status'],
    }));
  };
  const resetSearch = (): void => {
    setKeyword('');
    setSystem('');
    setStatus('');
    setQuery((q) => ({ page: 1, pageSize: q.pageSize }));
  };

  const openDetail = useCallback((id: string) => {
    setDetail({ open: true, id });
  }, []);

  const handleDelete = async (row: LicenseSummary): Promise<void> => {
    const ok = await confirm({
      title: '删除授权记录',
      content: `确定删除授权记录 ${row.licenseId}？只删除签发台账，不影响客户已拿到的授权文件。`,
      okText: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteLicense(row.id);
      toast.success('已删除');
      void refresh();
    } catch {
      /* http 拦截器已 toast */
    }
  };

  const handleRevoke = async (row: LicenseSummary): Promise<void> => {
    const ok = await confirm({
      title: '撤销授权',
      content: `确定撤销 ${row.licenseId}？离线授权无法远程吊销：撤销只影响签发台账与下载，客户已拿到的文件在到期前仍可验签。`,
      okText: '撤销',
      danger: true,
    });
    if (!ok) return;
    try {
      await revokeLicense(row.id, '');
      toast.success('已撤销');
      void refresh();
    } catch {
      /* http 拦截器已 toast */
    }
  };

  const handleRestore = async (row: LicenseSummary): Promise<void> => {
    try {
      await restoreLicense(row.id);
      toast.success('已恢复为有效');
      void refresh();
    } catch {
      /* http 拦截器已 toast */
    }
  };

  /** 行内动作：详情、下载（有效且有权限）；撤销 / 恢复与删除进「更多」 */
  const rowActions = useCallback(
    (row: LicenseSummary): Array<{ key: string; node: ReactNode }> => {
      const actions: Array<{ key: string; node: ReactNode }> = [
        {
          key: 'detail',
          node: (
            <Button variant="ghost" size="sm" onClick={() => openDetail(row.id)}>
              详情
            </Button>
          ),
        },
      ];
      if (row.status === 'active' && perm.has(PERM.LICENSE_DOWNLOAD)) {
        actions.push({
          key: 'download',
          node: (
            <Button variant="ghost" size="sm" onClick={() => void downloadLicense(row.id, row.licenseId)}>
              下载
            </Button>
          ),
        });
      }
      return actions;
    },
    [perm, openDetail],
  );

  const moreItems = useCallback(
    (row: LicenseSummary) => {
      const items: Array<{ key: string; label: string; onSelect: () => void; danger?: boolean; divider?: boolean }> = [];
      if (perm.has(PERM.LICENSE_REVOKE)) {
        items.push(
          row.status === 'active'
            ? { key: 'revoke', label: '撤销', onSelect: () => void handleRevoke(row) }
            : { key: 'restore', label: '恢复为有效', onSelect: () => void handleRestore(row) },
        );
      }
      if (perm.has(PERM.LICENSE_DELETE)) {
        items.push({ key: 'delete', label: '删除', danger: true, divider: items.length > 0, onSelect: () => void handleDelete(row) });
      }
      return items;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [perm],
  );

  const columns: TableColumn<LicenseSummary>[] = useMemo(
    () => [
      {
        key: 'licenseId',
        title: '授权编号',
        width: 230,
        render: (row) => (
          <span className="mono text-xs text-ink-2" title={row.licenseId}>
            {row.licenseId}
          </span>
        ),
      },
      {
        key: 'product',
        title: '产品',
        width: 140,
        ellipsis: true,
        render: (row) => (
          <span className="text-ink-2" title={row.system}>
            {row.productName || row.system}
          </span>
        ),
      },
      {
        key: 'edition',
        title: '版本',
        width: 100,
        render: (row) => <EditionTag edition={row.edition} registry={registryOf(row.system) ?? undefined} />,
      },
      { key: 'status', title: '状态', width: 90, render: (row) => <LicenseStatusTag row={row} /> },
      {
        key: 'licensee',
        title: '授权对象',
        ellipsis: true,
        render: (row) => (
          <span className="text-ink-2" title={row.licensee}>
            {row.licensee || '—'}
          </span>
        ),
      },
      { key: 'expiresAt', title: '有效期至', width: 150, render: (row) => <LicenseExpiry expiresAt={row.expiresAt} /> },
      {
        key: 'fingerprints',
        title: '机器绑定',
        width: 90,
        render: (row) =>
          (row.fingerprints ?? []).length ? <Tag tone="neutral" size="sm">{row.fingerprints.length} 台</Tag> : <Tag tone="warning" size="sm">不绑机</Tag>,
      },
      { key: 'createdBy', title: '签发人', width: 90 },
      {
        key: 'createdAt',
        title: '签发时间',
        width: 160,
        render: (row) => <span className="tabular text-xs text-ink-3">{formatDate(row.createdAt, 'second')}</span>,
      },
      {
        key: 'actions',
        title: '操作',
        align: 'right',
        width: 170,
        render: (row) => {
          const more = moreItems(row);
          return (
            <div className="flex items-center justify-end gap-1 whitespace-nowrap">
              {rowActions(row).map((a) => (
                <span key={a.key}>{a.node}</span>
              ))}
              {more.length ? <Dropdown items={more} trigger={<DropdownTrigger />} triggerLabel={`${row.licenseId} 的更多操作`} /> : null}
            </div>
          );
        },
      },
    ],
    [registryOf, rowActions, moreItems],
  );

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <PageHeader
        title="授权管理"
        description="按产品签发、查看、下载与撤销离线授权文件"
        icon="license"
        actions={
          perm.has(PERM.LICENSE_SIGN) ? (
            <Button variant="primary" icon="plus" onClick={() => setSignOpen(true)}>
              签发授权
            </Button>
          ) : null
        }
      />

      <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
        <SearchField label="关键字">
          <Input size="sm" className="w-52" placeholder="编号 / 授权对象 / 备注" value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        </SearchField>
        <SearchField label="产品">
          <Select
            size="sm"
            className="w-44"
            placeholder="全部产品"
            clearable
            options={products.map((p) => ({ value: p.code, label: p.status === 'enabled' ? p.name : `${p.name}（已停用）` }))}
            value={system}
            onChange={(v) => setSystem(String(v ?? ''))}
          />
        </SearchField>
        <SearchField label="状态">
          <Select size="sm" className="w-28" placeholder="全部状态" clearable options={STATUS_OPTIONS} value={status} onChange={(v) => setStatus(String(v ?? ''))} />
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
          emptyText="还没有授权记录"
          emptyDescription="点击右上角「签发授权」开始"
          footer={
            data ? (
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onChange={(page, pageSize) => setQuery((q) => ({ ...q, page, pageSize }))} />
            ) : null
          }
        />
      )}

      <LicenseDetailDrawer
        open={detail.open}
        licenseId={detail.id}
        registryOf={registryOf}
        onClose={() => setDetail({ open: false, id: null })}
        onChanged={() => void refresh()}
      />
      <SignLicenseModal
        open={signOpen}
        products={products}
        onClose={() => setSignOpen(false)}
        onSigned={() => {
          setSignOpen(false);
          void refresh();
        }}
      />
    </div>
  );
}

/* ================= 详情抽屉 ================= */

function LicenseDetailDrawer({
  open,
  licenseId,
  registryOf,
  onClose,
  onChanged,
}: {
  open: boolean;
  licenseId: string | null;
  registryOf: (code: string) => Registry | null;
  onClose: () => void;
  onChanged: () => void;
}): ReactNode {
  const perm = usePermission();
  const [detail, setDetail] = useState<LicenseDetail | null>(null);
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback((): void => {
    if (!licenseId) return;
    getLicense(licenseId)
      .then(setDetail)
      .catch((err: Error) => setError(err.message));
  }, [licenseId]);

  useEffect(() => {
    if (!open || !licenseId) return;
    setDetail(null);
    setError('');
    load();
  }, [open, licenseId, load]);

  const toggleStatus = async (): Promise<void> => {
    if (!detail) return;
    if (detail.status === 'active') {
      const ok = await confirm({
        title: '撤销授权',
        content: `确定撤销 ${detail.licenseId}？撤销后不可再下载；客户已拿到的文件在到期前仍可验签。`,
        okText: '撤销',
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      if (detail.status === 'active') {
        await revokeLicense(detail.id, '');
        toast.success('已撤销');
      } else {
        await restoreLicense(detail.id);
        toast.success('已恢复为有效');
      }
      load();
      onChanged();
    } catch {
      /* http 拦截器已 toast */
    } finally {
      setBusy(false);
    }
  };

  const registry = detail ? registryOf(detail.system) : null;

  return (
    <Drawer open={open} onClose={onClose} title="授权详情" width={560} maskClosable={false}>
      {!detail ? (
        error ? (
          <ErrorState description={error} onRetry={load} />
        ) : (
          <div className="flex justify-center py-16">
            <Spinner size={20} label="加载详情" />
          </div>
        )
      ) : (
        <div className="flex flex-col gap-5">
          <dl className="flex flex-col gap-2.5 text-13">
            <Row label="授权编号">
              <span className="mono text-xs">{detail.licenseId}</span>
            </Row>
            <Row label="产品">
              {detail.productName || detail.system}
              <span className="mono ml-1.5 text-xs text-ink-3">{detail.system}</span>
            </Row>
            <Row label="版本">
              <EditionTag edition={detail.edition} registry={registry ?? undefined} />
            </Row>
            <Row label="状态">
              <LicenseStatusTag row={detail} />
              {detail.status === 'revoked' ? (
                <span className="ml-2 text-xs text-ink-3">
                  {detail.revokedBy}
                  {detail.revokedAt ? ` · ${formatDate(detail.revokedAt, 'second')}` : ''}
                  {detail.revokeReason ? `（${detail.revokeReason}）` : ''}
                </span>
              ) : null}
            </Row>
            <Row label="授权对象">
              {detail.licensee || '—'}
              {detail.customer ? <span className="ml-1.5 text-xs text-ink-3">（客户 #{detail.customer.id}）</span> : null}
            </Row>
            <Row label="签发时间">{formatDate(detail.issuedAt, 'second')}</Row>
            <Row label="到期时间">{expiryText(detail)}</Row>
            <Row label="配额覆盖">{formatQuotas(detail.quotas, registry ?? undefined)}</Row>
            <Row label="功能清单">{formatFeatures(detail.features, detail.edition, registry ?? undefined)}</Row>
            <Row label="机器绑定">
              {(detail.fingerprints ?? []).length ? (
                <span className="flex flex-col gap-0.5">
                  {detail.fingerprints.map((fp) => (
                    <code key={fp} className="text-xs">
                      {fp}
                    </code>
                  ))}
                </span>
              ) : (
                '不绑机（任意机器可激活）'
              )}
            </Row>
            <Row label="签发钥指纹">
              <span className="mono text-xs">{detail.keyFingerprint || '—'}</span>
            </Row>
            <Row label="签发人">{`${detail.createdBy} · ${formatDate(detail.createdAt, 'second')}`}</Row>
            {detail.notes ? <Row label="备注">{detail.notes}</Row> : null}
          </dl>

          <div>
            <p className="mb-1.5 text-13 font-medium text-ink-2">授权文件原文（单行）</p>
            <pre className="mono max-h-40 overflow-y-auto whitespace-pre-wrap break-all rounded border border-line bg-sunken px-3 py-2.5 text-xs leading-relaxed text-ink-2">
              {detail.token}
            </pre>
          </div>

          <div className="flex flex-wrap gap-2">
            {detail.status === 'active' && perm.has(PERM.LICENSE_DOWNLOAD) ? (
              <Button icon="download" onClick={() => void downloadLicense(detail.id, detail.licenseId)}>
                下载授权文件
              </Button>
            ) : null}
            <Button
              icon="check"
              loading={verifying}
              onClick={() => {
                setVerifying(true);
                verifyLicense(detail.token)
                  .then((res) => {
                    const payload = res.payload as { licenseId?: string };
                    toast.success(`验签通过：${String(payload.licenseId ?? '')}`);
                  })
                  .catch((err: Error) => toast.error(err.message))
                  .finally(() => setVerifying(false));
              }}
            >
              复核验签
            </Button>
            <Button
              icon="copy"
              onClick={() => {
                navigator.clipboard
                  .writeText(detail.token)
                  .then(() => toast.success('授权文件已复制'))
                  .catch(() => toast.error('复制失败，请手动选择复制'));
              }}
            >
              复制原文
            </Button>
            {perm.has(PERM.LICENSE_REVOKE) ? (
              <Button
                icon={detail.status === 'active' ? 'close' : 'refresh'}
                loading={busy}
                className={detail.status === 'active' ? 'text-danger hover:bg-danger-bg' : undefined}
                onClick={() => void toggleStatus()}
              >
                {detail.status === 'active' ? '撤销' : '恢复为有效'}
              </Button>
            ) : null}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-start gap-3">
      <dt className="shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0 break-all text-ink">{children}</dd>
    </div>
  );
}

function expiryText(detail: LicenseDetail): string {
  if (!detail.expiresAt) return '永久授权';
  const text = formatDate(detail.expiresAt, 'second');
  return detail.expired ? `${text}（已过期）` : text;
}

/* ================= 签发弹窗（注册文件驱动） ================= */

interface SignFormState {
  system: string;
  customerId: string;
  edition: string;
  licensee: string;
  licenseId: string;
  issuedAt: string;
  expiresAt: string;
  permanentConfirmed: boolean;
  featureMode: 'preset' | 'explicit';
  features: string[];
  quotas: Record<string, string>;
  fingerprints: string;
  notes: string;
}

function emptyForm(): SignFormState {
  return {
    system: '',
    customerId: '',
    edition: '',
    licensee: '',
    licenseId: '',
    issuedAt: localNow(),
    expiresAt: localAfterDays(90),
    permanentConfirmed: false,
    featureMode: 'preset',
    features: [],
    quotas: {},
    fingerprints: '',
    notes: '',
  };
}

/** datetime-local 控件的本地时间串（YYYY-MM-DDTHH:mm） */
function localNow(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/** 短周期默认到期：签发后 90 天（与后端 issuance.defaultValidityDays 对齐） */
function localAfterDays(days: number): string {
  const d = new Date(Date.now() + days * 24 * 3600 * 1000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function SignLicenseModal({
  open,
  products,
  onClose,
  onSigned,
}: {
  open: boolean;
  /** 全部产品简表（含停用）；签发只列启用中的 */
  products: ProductOption[];
  onClose: () => void;
  onSigned: () => void;
}): ReactNode {
  const [form, setForm] = useState<SignFormState>(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);

  useEffect(() => {
    if (!open) return;
    listCustomerOptions()
      .then(setCustomers)
      .catch(() => setCustomers([]));
  }, [open]);

  const enabled = useMemo(() => products.filter((p) => p.status === 'enabled'), [products]);
  const selected = enabled.find((p) => p.code === form.system);
  // 版本 / 配额 / 功能全部由所选产品的注册文件驱动；产品未选或注册文件损坏时不渲染这些区块。
  const registry = selected?.registry ?? null;
  const preset = registry ? editionPreset(registry, form.edition) : {};

  const patch = (p: Partial<SignFormState>): void => setForm((f) => ({ ...f, ...p }));
  const close = (): void => {
    setForm(emptyForm());
    setError('');
    onClose();
  };

  /** 切换产品后重置版本 / 配额 / 功能：不同产品的键集合不同，不能沿用 */
  const onProductChange = (code: string): void => {
    const reg = enabled.find((p) => p.code === code)?.registry ?? null;
    patch({ system: code, edition: reg ? (Object.keys(reg.editions)[0] ?? '') : '', featureMode: 'preset', features: [], quotas: {} });
  };

  const submit = async (): Promise<void> => {
    if (!form.system) {
      setError('请选择产品');
      return;
    }
    if (!registry) {
      setError('该产品的注册文件不可用，请先在产品管理重新导入');
      return;
    }
    if (!form.edition) {
      setError('请选择版本');
      return;
    }
    if (!form.licensee.trim()) {
      setError('请填写授权对象，或选择客户带入');
      return;
    }
    const quotas: Record<string, number> = {};
    for (const key of quotaKeys(registry)) {
      const raw = form.quotas[key]?.trim();
      if (raw === undefined || raw === '') continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < -1) {
        setError(`配额「${quotaLabel(registry, key)}」须为 ≥ -1 的整数（-1 表示无限）`);
        return;
      }
      quotas[key] = n;
    }
    setSaving(true);
    setError('');
    try {
      const resp = await signLicense({
        system: form.system,
        customerId: form.customerId ? Number(form.customerId) : undefined,
        edition: form.edition,
        licensee: form.licensee.trim(),
        licenseId: form.licenseId.trim() || undefined,
        quotas,
        features: form.featureMode === 'explicit' ? form.features : null,
        issuedAt: form.issuedAt ? new Date(form.issuedAt).toISOString() : undefined,
        expiresAt: form.permanentConfirmed ? null : form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        permanentConfirmed: form.permanentConfirmed,
        fingerprints: form.fingerprints
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        notes: form.notes.trim() || undefined,
      });
      toast.success(`已签发 ${resp.license.licenseId}`);
      const warnings = resp.warnings ?? [];
      if (warnings.length) toast.warning(warnings.join('；'), { duration: 6000 });
      setForm(emptyForm());
      onSigned();
    } catch (err) {
      setError(err instanceof Error ? err.message : '签发失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="签发授权"
      width="lg"
      maskClosable={false}
      footer={
        <>
          <Button variant="default" onClick={close}>
            取消
          </Button>
          <Button variant="primary" icon="check" loading={saving} disabled={!form.system || !form.edition} onClick={() => void submit()}>
            签发
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Field
            name="system"
            label="产品"
            required
            hint={selected ? `版本、配额与功能按「${selected.name}」的注册文件校验` : undefined}
          >
            <Select
              name="system"
              placeholder="选择要签发的产品"
              options={enabled.map((p) => ({ value: p.code, label: `${p.name}（${p.code}）` }))}
              value={form.system}
              onChange={(v) => onProductChange(String(v ?? ''))}
            />
          </Field>
          <Field name="edition" label="版本" required hint={registry ? undefined : '先选择产品'}>
            <Select
              name="edition"
              placeholder={registry ? '选择版本' : '—'}
              disabled={!registry}
              options={registry ? editionOptions(registry) : []}
              value={form.edition}
              onChange={(v) => patch({ edition: String(v ?? ''), featureMode: 'preset', features: [] })}
            />
          </Field>
          <Field name="customerId" label="客户" hint="选择后带入授权对象；也可不选">
            <Select
              name="customerId"
              placeholder="不关联客户"
              clearable
              options={customers.map((c) => ({ value: String(c.id), label: c.name }))}
              value={form.customerId}
              onChange={(v) => {
                const id = String(v ?? '');
                const hit = customers.find((c) => String(c.id) === id);
                patch({ customerId: id, licensee: hit ? hit.name : form.licensee });
              }}
            />
          </Field>
          <Field name="licensee" label="授权对象" required>
            <Input name="licensee" placeholder="如：杭州云启科技有限公司" value={form.licensee} onChange={(e) => patch({ licensee: e.target.value })} />
          </Field>
          <Field name="licenseId" label="授权编号" hint="留空自动生成" className="col-span-2">
            <Input name="licenseId" className="mono" placeholder="留空自动生成" value={form.licenseId} onChange={(e) => patch({ licenseId: e.target.value })} />
          </Field>
          <Field name="issuedAt" label="签发时间">
            <Input name="issuedAt" type="datetime-local" value={form.issuedAt} onChange={(e) => patch({ issuedAt: e.target.value })} />
          </Field>
          <Field name="expiresAt" label="到期时间" hint="短周期默认 90 天，单次上限 90 天；到期重签续期">
            <Input
              name="expiresAt"
              type="datetime-local"
              disabled={form.permanentConfirmed}
              value={form.expiresAt}
              onChange={(e) => patch({ expiresAt: e.target.value })}
            />
          </Field>
          <Field name="permanentConfirmed" label="永久授权" hint="离线无法吊销，勾选即显式确认">
            <Checkbox
              checked={form.permanentConfirmed}
              onChange={(checked) => patch({ permanentConfirmed: checked })}
              label="显式确认签发永久授权（无到期时间）"
            />
          </Field>
        </div>

        {registry ? (
          <>
            <Field
              name="features"
              label="功能清单"
              hint={`版本预设：${editionFeatures(registry, form.edition)
                .map((f) => featureLabel(registry, f))
                .join('、') || '无'}`}
            >
              <div className="flex flex-col gap-2">
                <Radio
                  name="featureMode"
                  direction="row"
                  value={form.featureMode}
                  onChange={(v) => patch({ featureMode: v as SignFormState['featureMode'] })}
                  options={[
                    { value: 'preset', label: '跟随版本预设' },
                    { value: 'explicit', label: '显式指定' },
                  ]}
                />
                {form.featureMode === 'explicit' ? (
                  <div className="grid grid-cols-2 gap-2 rounded border border-line px-3 py-2.5 md:grid-cols-3">
                    {featureKeys(registry).map((key) => (
                      <Checkbox
                        key={key}
                        checked={form.features.includes(key)}
                        onChange={(checked) =>
                          patch({ features: checked ? [...form.features, key] : form.features.filter((f) => f !== key) })
                        }
                        label={`${featureLabel(registry, key)}（${key}）`}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            </Field>

            <Field name="quotas" label="配额覆盖" hint="留空 = 跟随版本预设；-1 = 无限">
              <div className="grid grid-cols-2 gap-2.5 rounded border border-line px-3 py-3 md:grid-cols-3">
                {quotaKeys(registry).map((key) => (
                  <Field key={key} name={`quota-${key}`} label={quotaLabel(registry, key)}>
                    <Input
                      size="sm"
                      type="number"
                      placeholder={`预设 ${formatLimit(preset[key] ?? 0)}`}
                      value={form.quotas[key] ?? ''}
                      onChange={(e) => patch({ quotas: { ...form.quotas, [key]: e.target.value } })}
                    />
                  </Field>
                ))}
              </div>
            </Field>
          </>
        ) : form.system ? (
          <p className="rounded border border-warning-border bg-warning-bg px-3 py-2 text-13 text-warning">
            产品 {form.system} 的注册文件不可用（已损坏或未加载），请先在产品管理重新导入。
          </p>
        ) : (
          <p className="text-13 text-ink-3">选择产品后，版本 / 配额 / 功能将按该产品的注册文件加载。</p>
        )}

        <Field name="fingerprints" label="机器指纹绑定" hint="每行一个机器指纹（客户从产品的授权管理页回传）；留空 = 不绑机">
          <Textarea name="fingerprints" className="mono" rows={2} value={form.fingerprints} onChange={(e) => patch({ fingerprints: e.target.value })} />
        </Field>
        <Field name="notes" label="备注" hint="选填，写入授权载荷">
          <Input name="notes" placeholder="如：示例授权，演示与联调用" value={form.notes} onChange={(e) => patch({ notes: e.target.value })} />
        </Field>

        {error ? (
          <p role="alert" className="rounded border border-danger-border bg-danger-bg px-3 py-2 text-13 text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
