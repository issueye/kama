/**
 * F-工作台：紧凑指标行 + 最新签发 / 临期 / 按产品分布 + 最近动态 + 签发密钥状态。
 * 数据来自 GET /api/dashboard（一次取齐）与 GET /api/products/options（产品名翻译）。
 * 指标行而不是四张大卡片（DOC-05 §2 #5）；卡片只有 1px 边框，无阴影。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Icon, EmptyState, ErrorState, Spinner } from 'chestnut';
import { formatDate, usePermission } from '@aluka/admin-web';
import { getDashboard, listProductOptions } from '@/api/admin';
import type { DashboardResp, LicenseSummary } from '@/types/admin';
import { PERM } from '@/types/permission';
import { LicenseExpiry } from '@/pages/license/Expiry';
import { AUDIT_LABEL, EditionTag } from '@/pages/shared';

export default function DashboardPage(): ReactNode {
  const perm = usePermission();
  const [data, setData] = useState<DashboardResp | null>(null);
  const [productNames, setProductNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const load = (): void => {
    setLoading(true);
    // 授权域数据来自本模块的工作台贡献（框架按 Contributor 合并）：模块缺席时这些键缺失，按「业务区块可缺席」兜底
    Promise.all([
      getDashboard(),
      // 产品简表仅需登录；失败不影响工作台，只是「按产品」一栏退回显示编码
      listProductOptions().catch(() => [] as Awaited<ReturnType<typeof listProductOptions>>),
    ])
      .then(([resp, products]) => {
        setData(resp);
        setProductNames(Object.fromEntries(products.map((p) => [p.code, p.name])));
        setError('');
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner size={22} label="加载工作台" />
      </div>
    );
  }
  if (error && !data) {
    return <ErrorState description={error} onRetry={load} />;
  }
  if (!data) return null;

  const recentAudit = data.recentAudit ?? [];
  const stats = data.stats ?? {};
  const expiringSoon = data.expiringSoon ?? [];
  const recent = data.recentLicenses ?? [];
  const byProduct = Object.entries(data.licenseByProduct ?? {}).sort(([, a], [, b]) => b - a);
  const key = data.key;

  const metrics: Array<{ label: string; value: number; hint: string; danger?: boolean }> = [
    { label: '授权总数', value: stats.licenseTotal ?? 0, hint: '累计签发记录' },
    { label: '在期授权', value: stats.licenseActive ?? 0, hint: `永久授权 ${stats.licensePermanent ?? 0} 份` },
    { label: '已到期', value: stats.licenseExpired ?? 0, hint: '按当前时间计算', danger: (stats.licenseExpired ?? 0) > 0 },
    { label: '已撤销', value: stats.licenseRevoked ?? 0, hint: '仅签发台账' },
    { label: '产品', value: stats.products ?? 0, hint: '已导入的注册文件' },
    { label: '客户', value: stats.customers ?? 0, hint: '被授权方' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="工作台" description="签发概览、临期提醒与最近动态" icon="dashboard" />

      {!key?.pubExists && perm.has(PERM.KEY_READ) ? (
        <p className="flex items-start gap-2 rounded border border-warning-border bg-warning-bg px-3 py-2 text-13 text-warning">
          <Icon name="warning" size={15} className="mt-0.5 shrink-0" />
          <span>
            签发密钥尚未生成，无法签发授权。请前往
            <Link to="/keys" className="mx-1 text-ink-brand underline underline-offset-2">
              密钥管理
            </Link>
            生成密钥对。
          </span>
        </p>
      ) : null}

      <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-line bg-line xl:grid-cols-6">
        {metrics.map((m) => (
          <div key={m.label} className="bg-surface px-4 py-3">
            <dt className="text-xs text-ink-3">{m.label}</dt>
            <dd className={`tabular mt-1 text-20 font-semibold leading-tight ${m.danger ? 'text-danger' : 'text-ink'}`}>{m.value}</dd>
            <p className="mt-0.5 text-xs text-ink-3">{m.hint}</p>
          </div>
        ))}
      </dl>

      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
        <span>签发密钥</span>
        {key?.pubExists ? (
          <>
            <code className="mono text-ink-2" title={key.fingerprint}>
              {key.fingerprint || '—'}
            </code>
            <span>{key.algorithm} · 公钥需与各产品验签端配置的公钥一致</span>
          </>
        ) : (
          <span>未配置</span>
        )}
        {perm.has(PERM.KEY_READ) ? (
          <Link to="/keys" className="text-ink-brand hover:underline">
            密钥管理
          </Link>
        ) : null}
      </p>

      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="flex min-w-0 flex-col rounded-lg border border-line bg-surface">
          <header className="flex items-center justify-between border-b border-line px-4 py-3">
            <h3 className="text-sm font-semibold text-ink">最新签发</h3>
            {perm.has(PERM.LICENSE_LIST) ? (
              <Link to="/licenses" className="text-xs text-ink-brand hover:underline">
                查看全部
              </Link>
            ) : null}
          </header>
          <div className="flex flex-col">
            {recent.length === 0 ? (
              <EmptyState title="还没有签发记录" icon="license" className="py-10" />
            ) : (
              recent.map((item) => (
                <div key={item.id} className="admin-row-hover flex items-center gap-3 px-4 py-2.5 text-13">
                  <span className="mono min-w-0 flex-1 truncate text-xs text-ink-2" title={item.licenseId}>
                    {item.licenseId}
                  </span>
                  <span className="w-24 shrink-0 truncate text-xs text-ink-3" title={item.productName || item.system}>
                    {item.productName || item.system}
                  </span>
                  <EditionTag edition={item.edition} />
                  <span className="w-28 shrink-0 truncate text-right text-xs text-ink-3" title={item.licensee}>
                    {item.licensee || '—'}
                  </span>
                  <LicenseExpiry expiresAt={item.expiresAt} compact />
                </div>
              ))
            )}
          </div>
        </section>

        <Panel title="30 天内到期">
          {expiringSoon.length === 0 ? (
            <EmptyState title="暂无临期授权" icon="clock" className="py-10" />
          ) : (
            expiringSoon.map((item) => <ExpiringRow key={item.id} item={item} />)
          )}
        </Panel>

        <Panel title="按产品分布" hint="全部授权记录，含已撤销">
          {byProduct.length === 0 ? (
            <EmptyState title="暂无授权记录" icon="layers" className="py-10" />
          ) : (
            <ul className="flex flex-col gap-2 px-4 py-3">
              {byProduct.map(([code, count]) => {
                const total = stats.licenseTotal ?? 0;
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                  <li key={code} className="flex items-center gap-3 text-13">
                    <span className="w-32 shrink-0 truncate text-ink-2" title={code}>
                      {productNames[code] ?? code}
                    </span>
                    <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-sm bg-sunken">
                      <span className="block h-full rounded-sm bg-brand" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="tabular w-20 shrink-0 text-right text-xs text-ink-3">
                      {count} · {pct}%
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="最近动态"
          extra={
            perm.has(PERM.AUDIT_READ) ? (
              <Link to="/audit" className="text-xs text-ink-brand hover:underline">
                全部日志
              </Link>
            ) : null
          }
        >
          <div className="flex flex-col gap-2.5 px-4 py-3">
            {recentAudit.length === 0 ? (
              <EmptyState title="暂无动态" icon="audit" className="py-10" />
            ) : (
              recentAudit.map((entry) => (
                <div key={entry.id} className="flex items-baseline gap-2 text-13">
                  <span className="tabular shrink-0 text-xs text-ink-3">{formatDate(entry.time, 'datetime')}</span>
                  <code className="shrink-0 rounded bg-canvas px-1.5 py-px text-xs text-ink-2">{entry.username}</code>
                  <span className="min-w-0 truncate text-ink-2">
                    {AUDIT_LABEL[entry.action] ?? entry.action}
                    {entry.detail ? ` · ${entry.detail}` : ''}
                  </span>
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Panel({ title, hint, extra, children }: { title: string; hint?: string; extra?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <section className="flex min-w-0 flex-col rounded-lg border border-line bg-surface">
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">
          {title}
          {hint ? <span className="ml-2 text-xs font-normal text-ink-3">{hint}</span> : null}
        </h3>
        {extra}
      </header>
      {children}
    </section>
  );
}

function ExpiringRow({ item }: { item: LicenseSummary }): ReactNode {
  return (
    <div className="admin-row-hover flex items-center gap-3 px-4 py-2.5 text-13">
      <span className="mono min-w-0 flex-1 truncate text-xs text-ink-2" title={item.licenseId}>
        {item.licenseId}
      </span>
      <span className="min-w-0 flex-1 truncate text-xs text-ink-2" title={item.licensee}>
        {item.licensee || '—'}
      </span>
      <LicenseExpiry expiresAt={item.expiresAt} />
    </div>
  );
}
