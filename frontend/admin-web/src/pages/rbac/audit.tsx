/**
 * 审计日志视图：动作筛选 + 关键字 + 分页；展示登录与关键管理操作留痕
 */
import { useEffect, useState, type ReactNode } from 'react';
import {
  Input,
  PageContainer,
  Pagination,
  SearchBar,
  SearchField,
  Select,
  Table,
  Tag,
  type TableColumn,
} from 'chestnut';
import { useRequest } from '@/hooks/useRequest';
import { listAudit, type AuditListReq } from '@/api/admin';
import type { AuditLog } from '@/types/rbac';
import { formatDate } from '@/utils/format';
import { AUDIT_LABEL } from '@/pages/shared';

const ACTION_OPTIONS = [
  { value: '', label: '全部动作' },
  ...Object.entries(AUDIT_LABEL).map(([value, label]) => ({ value, label })),
];

export function AuditPage(): ReactNode {
  const [query, setQuery] = useState<AuditListReq>({ page: 1, pageSize: 20 });
  const [action, setAction] = useState('');
  const [keyword, setKeyword] = useState('');
  const { data, loading, error, run } = useRequest((q: AuditListReq) => listAudit(q));

  useEffect(() => {
    void run(query).catch(() => undefined);
  }, [run, query]);

  const applySearch = (): void => {
    setQuery((q) => ({
      ...q,
      page: 1,
      action: action || undefined,
      keyword: keyword.trim() || undefined,
    }));
  };

  const resetSearch = (): void => {
    setAction('');
    setKeyword('');
    setQuery((q) => ({ page: 1, pageSize: q.pageSize }));
  };

  const columns: TableColumn<AuditLog>[] = [
    {
      key: 'createdAt',
      title: '操作时间',
      width: 170,
      render: (row) => (
        <span className="tabular-nums text-xs text-ink-3">{formatDate(row.createdAt, 'second')}</span>
      ),
    },
    {
      key: 'username',
      title: '操作账号',
      width: 120,
      render: (row) => (
        <code className="rounded bg-canvas px-1.5 py-px text-xs text-ink-2">{row.username}</code>
      ),
    },
    {
      key: 'action',
      title: '动作类型',
      width: 130,
      render: (row) => {
        const label = AUDIT_LABEL[row.action] ?? row.action;
        const risky =
          row.action.includes('failed') ||
          row.action.endsWith('.delete') ||
          row.action === 'setup.init';
        return risky ? (
          <Tag tone="warning" size="sm">
            {label}
          </Tag>
        ) : (
          <span className="text-ink-2">{label}</span>
        );
      },
    },
    {
      key: 'detail',
      title: '详细信息',
      render: (row) => <span className="text-ink-2">{row.detail || '-'}</span>,
    },
    {
      key: 'ip',
      title: '来源 IP',
      width: 140,
      render: (row) => <span className="font-mono text-xs text-ink-3">{row.ip || '-'}</span>,
    },
    {
      key: 'durationMs',
      title: '耗时',
      width: 90,
      render: (row) => (
        <span className="tabular-nums text-xs text-ink-3">{row.durationMs} ms</span>
      ),
    },
  ];

  return (
    <PageContainer
      title="审计日志"
      description="系统关键写操作与用户认证事件审计留痕"
      icon="audit"
      bodyClassName="gap-4"
    >
      <div className="flex flex-col gap-4">
        <SearchBar onSearch={applySearch} onReset={resetSearch} loading={loading}>
          <SearchField label="动作类型">
            <Select
              className="w-40"
              options={ACTION_OPTIONS}
              value={action}
              onChange={(v) => setAction(String(v ?? ''))}
            />
          </SearchField>
          <SearchField label="关键字">
            <Input
              placeholder="操作用户 / 详情"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applySearch()}
            />
          </SearchField>
        </SearchBar>

        <Table
          columns={columns}
          dataSource={data?.items ?? []}
          rowKey={(row) => row.id}
          loading={loading}
          emptyText={error ? '加载失败' : '暂无审计日志'}
        />

        {data && data.total > 0 ? (
          <div className="flex justify-end pt-2">
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onChange={(page, pageSize) => setQuery((q) => ({ ...q, page, pageSize }))}
            />
          </div>
        ) : null}
      </div>
    </PageContainer>
  );
}

export default AuditPage;
