/**
 * 工作台概览页（路由 /dashboard，权限码 dashboard）。
 *
 * 信息架构沿用旧版工作台：规模指标 → 近期大屏（快速进入设计器 / 列表）→ 数据源健康 → 最近动态。
 * 变化在数据来源：旧版分别调用大屏 / 数据集 / 数据源三个列表接口拼装首页，
 * 迁移后统一取 **GET /api/dashboard**（框架统计 + 各 BI 模块贡献合并成一次响应，见 @/api/dashboard）。
 *
 * 缺席语义：stats 的业务键随模块注册情况缺失，recentScreens / datasourceHealth / recentAudit
 * 可能缺席或为空数组 → 指标显示「—」（不假设 0），列表走空态。
 *
 * 样式遵守 DOC-05：纯语义 token、圆角 ≤ 8px、卡片无阴影、无渐变与玻璃拟态、无 emoji 图标。
 */
import { useEffect, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  PageContainer,
  Skeleton,
  StatCard,
  StatusDot,
  Table,
  Tag,
  type TableColumn,
  type TagTone,
} from 'chestnut';
import {
  getDashboard,
  type DashboardAuditEntry,
  type DashboardDatasourceHealth,
  type DashboardRecentScreen,
} from '@/api/dashboard';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import { PERM } from '@/types/permission';
import { formatDate } from '@/utils/format';

/** 与后端 dashboardRecentLimit（8）一致：服务端已截断，前端再兜一次以防契约漂移 */
const RECENT_AUDIT_LIMIT = 8;
/** 缺失字段的统一占位（DOC-05 §2 #15：空值用 em dash，不用 0） */
const EMPTY = '—';
/** 指标行固定 8 格：紧凑屏两行四列，宽屏一行八列 */
const METRIC_SKELETON_COUNT = 8;

/** 首屏骨架：与真实布局同构，避免数据到达时页面跳动（DOC-05 §8 加载态） */
function DashboardSkeleton(): ReactNode {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 2xl:grid-cols-8">
        {Array.from({ length: METRIC_SKELETON_COUNT }).map((_, index) => (
          <div key={`metric-${String(index)}`} className="rounded-lg border border-line bg-surface p-4">
            <Skeleton width="60%" height={12} />
            <Skeleton width="40%" height={20} className="mt-2" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-lg border border-line bg-surface p-4 lg:col-span-2">
          <Skeleton rows={6} height={14} />
        </div>
        <div className="rounded-lg border border-line bg-surface p-4">
          <Skeleton rows={4} height={14} />
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage(): ReactNode {
  const { t } = useTranslation('dashboard');
  const perm = usePermission();
  const navigate = useNavigate();

  const { data, loading, error, run } = useRequest(getDashboard);

  useEffect(() => {
    void run().catch(() => undefined);
  }, [run]);

  const reload = (): void => {
    void run().catch(() => undefined);
  };

  const stats = data?.stats;
  const recentScreens = data?.recentScreens ?? [];
  const datasourceHealth = data?.datasourceHealth ?? [];
  const recentAudit: DashboardAuditEntry[] = (data?.recentAudit ?? []).slice(0, RECENT_AUDIT_LIMIT);

  /** 模块缺席时对应键不存在：指标显示「—」而不是 0 */
  const statValue = (value: number | undefined): number | string =>
    typeof value === 'number' ? value : EMPTY;

  const metrics: { key: string; label: string; value: number | string }[] = [
    { key: 'screens', label: t('metrics.totalScreens'), value: statValue(stats?.screens) },
    { key: 'publishedScreens', label: t('metrics.publishedScreens'), value: statValue(stats?.publishedScreens) },
    { key: 'datasources', label: t('metrics.totalDatasources'), value: statValue(stats?.datasources) },
    { key: 'datasets', label: t('metrics.totalDatasets'), value: statValue(stats?.datasets) },
    { key: 'templates', label: t('metrics.totalTemplates'), value: statValue(stats?.templates) },
    { key: 'assets', label: t('metrics.totalAssets'), value: statValue(stats?.assets) },
    { key: 'announcements', label: t('metrics.totalAnnouncements'), value: statValue(stats?.announcements) },
    { key: 'users', label: t('metrics.totalUsers'), value: statValue(stats?.users) },
  ];

  /** 大屏状态文案：契约只有 draft / published / offline，出现新值时原样展示 */
  const screenStatusLabel = (status: string | undefined): string => {
    if (status === 'draft') return t('statusDraft');
    if (status === 'published') return t('statusPublished');
    if (status === 'offline') return t('statusOffline');
    return status || EMPTY;
  };

  const screenStatusTone = (status: string | undefined): TagTone => {
    if (status === 'published') return 'success';
    if (status === 'offline') return 'warning';
    return 'neutral';
  };

  /** 审计动作中文名：动作编码含点号（如 user.create），而 i18next 的 keySeparator 是「.」，查表时换成下划线 */
  const auditActionLabel = (action: string | undefined): string =>
    action ? t(`auditAction.${action.replace(/\./g, '_')}`, { defaultValue: action }) : EMPTY;

  // 快速进入大屏：有设计权限进设计器，否则退到列表页；两者都没有时行不可点
  const canOpenScreen = perm.hasAny([PERM.SCREEN_DESIGN, PERM.SCREEN_LIST]);
  const openScreen = (screen: DashboardRecentScreen): void => {
    if (perm.has(PERM.SCREEN_DESIGN)) navigate(`/bi/screen/${screen.id}/design`);
    else if (perm.has(PERM.SCREEN_LIST)) navigate('/bi/screen');
  };

  const screenColumns: TableColumn<DashboardRecentScreen>[] = [
    {
      key: 'name',
      title: t('fields.name', { ns: 'common' }),
      render: (row) => (
        <span className={`flex min-w-0 items-center gap-1.5 ${canOpenScreen ? 'text-ink-link' : 'text-ink'}`}>
          <Icon name="layout" size={14} className="shrink-0 text-ink-3" />
          <span className="truncate font-medium" title={row.name}>
            {row.name || EMPTY}
          </span>
          {canOpenScreen ? <Icon name="chevron-right" size={13} className="shrink-0 text-ink-dis" /> : null}
        </span>
      ),
    },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 110,
      render: (row) => (
        <Tag tone={screenStatusTone(row.status)} dot>
          {screenStatusLabel(row.status)}
        </Tag>
      ),
    },
    {
      key: 'updatedAt',
      title: t('fields.updatedAt', { ns: 'common' }),
      width: 150,
      render: (row) => (
        <span className="tabular-nums text-xs text-ink-3">
          {row.updatedAt ? formatDate(row.updatedAt) : EMPTY}
        </span>
      ),
    },
  ];

  const datasourceColumns: TableColumn<DashboardDatasourceHealth>[] = [
    {
      key: 'name',
      title: t('fields.name', { ns: 'common' }),
      render: (row) => (
        <span className="truncate text-ink" title={row.name}>
          {row.name || EMPTY}
        </span>
      ),
    },
    {
      key: 'type',
      title: t('fields.type'),
      width: 110,
      render: (row) => <span className="font-mono text-xs uppercase text-ink-3">{row.type || EMPTY}</span>,
    },
    {
      key: 'status',
      title: t('fields.status', { ns: 'common' }),
      width: 100,
      render: (row) =>
        row.status === 1 ? (
          <StatusDot tone="success" text={t('statusNormal')} />
        ) : row.status === 0 ? (
          <StatusDot tone="neutral" text={t('state.disabled', { ns: 'common' })} />
        ) : (
          <span className="text-ink-3">{EMPTY}</span>
        ),
    },
  ];

  const renderBody = (): ReactNode => {
    if (error && !data) {
      return <ErrorState description={error.message} traceId={error.traceId} onRetry={reload} />;
    }
    // 首帧（effect 尚未发起请求）与加载中同样走骨架，避免先闪一帧空态
    if (!data) return <DashboardSkeleton />;

    return (
      <>
        {/* 规模指标：模块缺席的键显示 —，不假设为 0 */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 2xl:grid-cols-8">
          {metrics.map((metric) => (
            <StatCard key={metric.key} title={metric.label} value={metric.value} animate={false} />
          ))}
        </div>
        <p className="text-xs text-ink-3">
          {t('metricHint', { audit: statValue(stats?.audit), logins: statValue(stats?.loginToday) })}
        </p>

        <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-3">
          {/* 近期大屏：点击行进入设计器（无设计权限则退到列表页） */}
          <section className="flex min-w-0 flex-col gap-2 lg:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-13 font-semibold text-ink">
                <Icon name="layout" size={15} className="text-ink-2" />
                {t('recentScreens')}
              </h2>
              {perm.has(PERM.SCREEN_LIST) ? (
                <Link to="/bi/screen" className="text-12 text-ink-link hover:text-ink-brand">
                  {t('viewAll')}
                </Link>
              ) : null}
            </div>
            <Table
              bordered={false}
              columns={screenColumns}
              dataSource={recentScreens}
              rowKey={(row) => row.id}
              loading={loading}
              onRowClick={canOpenScreen ? openScreen : undefined}
              empty={<EmptyState title={t('emptyScreens')} icon="layout" className="py-8" />}
            />
          </section>

          <div className="flex min-w-0 flex-col gap-5">
            {/* 数据源健康：status 1=启用 0=禁用，缺失显示 — */}
            <section className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-13 font-semibold text-ink">
                  <Icon name="datasource" size={15} className="text-ink-2" />
                  {t('connectedDatasources')}
                </h2>
                {perm.has(PERM.DATASOURCE_LIST) ? (
                  <Link to="/bi/datasource" className="text-12 text-ink-link hover:text-ink-brand">
                    {t('manage')}
                  </Link>
                ) : null}
              </div>
              <Table
                bordered={false}
                columns={datasourceColumns}
                dataSource={datasourceHealth}
                rowKey={(row) => row.id}
                loading={loading}
                empty={<EmptyState title={t('emptyDatasources')} icon="datasource" className="py-8" />}
              />
            </section>

            {/* 最近动态：框架审计，未收录的动作编码直接显示原串 */}
            <section className="flex min-w-0 flex-col gap-2 border-t border-line pt-4">
              <h2 className="flex items-center gap-1.5 text-13 font-semibold text-ink">
                <Icon name="audit" size={15} className="text-ink-2" />
                {t('recentAudit')}
              </h2>
              {recentAudit.length === 0 ? (
                <EmptyState title={t('emptyAudit')} icon="audit" className="py-8" />
              ) : (
                <div className="flex flex-col divide-y divide-line">
                  {recentAudit.map((entry) => (
                    <div key={entry.id} className="flex items-baseline gap-2 py-2 text-13">
                      <span className="shrink-0 tabular-nums text-xs text-ink-3">
                        {entry.createdAt ? formatDate(entry.createdAt, 'second') : EMPTY}
                      </span>
                      <code className="shrink-0 rounded bg-canvas px-1.5 py-px text-xs text-ink-2">
                        {entry.username || EMPTY}
                      </code>
                      <span className="min-w-0 truncate text-ink-2" title={entry.detail || undefined}>
                        {auditActionLabel(entry.action)}
                        {entry.detail ? ` · ${entry.detail}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </>
    );
  };

  return (
    <PageContainer
      title={t('title')}
      description={t('pageDescription')}
      icon="dashboard"
      bodyClassName="gap-4"
      actions={
        <>
          {perm.has(PERM.SCREEN_CREATE) ? (
            <Button variant="primary" icon="plus" onClick={() => navigate('/bi/screen')}>
              {t('createScreen')}
            </Button>
          ) : null}
          {perm.has(PERM.DATASET_LIST) ? (
            <Button icon="dataset" onClick={() => navigate('/bi/dataset')}>
              {t('manageDatasets')}
            </Button>
          ) : null}
        </>
      }
    >
      {renderBody()}
    </PageContainer>
  );
}
