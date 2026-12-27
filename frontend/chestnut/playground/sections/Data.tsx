import { useMemo, useState } from 'react';
import {
  Button,
  EditableTable,
  PageHeader,
  PageContainer,
  Pagination,
  SearchBar,
  SearchField,
  SectionCard,
  Segmented,
  Select,
  StatCard,
  Table,
  TabBar,
  Tabs,
  Tree,
  nextActiveTabKey,
  toast,
  type TabBarItem,
  type TableSize,
} from 'chestnut';
import { Demo } from './shared';

interface MetricConfig {
  id: string;
  name: string;
  category: string;
  quota: number;
  alert: boolean;
  effectiveDate: string;
}

const INITIAL_METRICS: MetricConfig[] = [
  { id: 'm1', name: '日活跃访问量 (DAU)', category: '流量', quota: 50000, alert: true, effectiveDate: '2026-09-01' },
  { id: 'm2', name: '全站 API 平均耗时', category: '性能', quota: 120, alert: true, effectiveDate: '2026-09-05' },
  { id: 'm3', name: '数据源同步失败率', category: '告警', quota: 2, alert: false, effectiveDate: '2026-09-06' },
];

/** 标签栏演示数据：刻意给够条数，让页签条在常见宽度下就已经溢出 */
const INITIAL_DOC_TABS: TabBarItem[] = [
  { key: 'sales', label: '销售总览', icon: 'screen', count: 12 },
  { key: 'region', label: '区域明细', icon: 'table' },
  { key: 'channel', label: '渠道对比', icon: 'bar' },
  { key: 'product', label: '商品结构', icon: 'pie' },
  { key: 'trend', label: '趋势分析', icon: 'line' },
  { key: 'target', label: '目标达成', icon: 'kpi' },
  { key: 'cost', label: '成本拆解', icon: 'stat' },
  { key: 'customer', label: '客户分群', icon: 'users' },
  { key: 'supply', label: '供应链协同', icon: 'link' },
  { key: 'risk', label: '风险预警', icon: 'warning' },
  { key: 'archive', label: '历史归档', icon: 'folder', disabled: true },
  { key: 'temp', label: '临时副本', icon: 'copy' },
];

interface Member {
  id: number;
  name: string;
  role: string;
  status: 0 | 1;
  remark: string;
  token: string;
  updatedAt: string;
}

const MEMBERS: Member[] = Array.from({ length: 23 }, (_, i) => ({
  id: i + 1,
  name: `成员 ${String(i + 1).padStart(2, '0')}`,
  role: ['管理员', '设计者', '查看者'][i % 3],
  status: (i % 4 === 0 ? 0 : 1) as 0 | 1,
  remark: `负责 Aluka Cloud 核心管控微服务与分布式数据湖仓集群运维，具备跨可用区容灾部署及紧急线上事故排查特权 (${i + 1})`,
  token: `ak_sec_${(i + 1).toString().padStart(3, '0')}_9f82ab7c631e840d21b`,
  updatedAt: `2026-08-${String((i % 28) + 1).padStart(2, '0')} 1${i % 10}:2${i % 6}`,
}));

export function Data() {
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [role, setRole] = useState('');
  const [loading, setLoading] = useState(false);
  const [checked, setChecked] = useState<Array<string | number>>(['u1']);
  const [selectedRowKeys, setSelectedRowKeys] = useState<(string | number)[]>([1, 3]);
  const [tableSize, setTableSize] = useState<TableSize>('md');
  const [metrics, setMetrics] = useState<MetricConfig[]>(INITIAL_METRICS);
  const [docTabs, setDocTabs] = useState<TabBarItem[]>(INITIAL_DOC_TABS);
  const [docTab, setDocTab] = useState(INITIAL_DOC_TABS[0].key);
  const [docSeq, setDocSeq] = useState(INITIAL_DOC_TABS.length);

  const addDocTab = (): void => {
    const seq = docSeq + 1;
    const key = `tab-${seq}`;
    setDocTabs((prev) => [...prev, { key, label: `未命名页签 ${seq}`, icon: 'heading' }]);
    setDocSeq(seq);
    setDocTab(key);
  };

  const closeDocTab = (key: string): void => {
    // 落点必须在过滤之前算：nextActiveTabKey 需要看到"还没被关掉"的那一份列表
    setDocTab(nextActiveTabKey(docTabs, key, docTab));
    setDocTabs((prev) => prev.filter((item) => item.key !== key));
  };

  const rows = useMemo(() => MEMBERS.slice((page - 1) * pageSize, page * pageSize), [page, pageSize]);

  const search = (): void => {
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      toast.success('查询完成');
    }, 800);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <PageHeader
          title="成员管理"
          description="演示 PageHeader + SearchBar + Table + Pagination 的列表页组合。"
          icon="users"
          actions={
            <Button variant="primary" size="sm" icon="plus">
              新增成员
            </Button>
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            title="总营收"
            value={1284500}
            prefix="¥"
            tooltip="全平台截至今日 24:00 的累计成交总金额"
            trends={[
              { label: '周同比', value: '14.2%', direction: 'up' },
              { label: '月环比', value: '3.1%', direction: 'up' },
            ]}
          />
          <StatCard
            title="活跃租户数"
            value={3842}
            suffix="家"
            trends={[
              { label: '周同比', value: '8.6%', direction: 'up' },
              { label: '月环比', value: '1.2%', direction: 'down' },
            ]}
          />
          <StatCard
            title="服务可用率"
            value={99.98}
            suffix="%"
            decimals={2}
            trends={[{ label: '同比', value: '0.04%', direction: 'up' }]}
          />
          <StatCard
            title="API 平均耗时"
            value={42}
            suffix="ms"
            tooltip="核心网关接口平均响应耗时，上升代表性能劣化"
            trends={[{ label: '周环比', value: '12ms', direction: 'down', inverted: true }]}
          />
        </div>
        <SearchBar onSearch={search} onReset={() => setRole('')} loading={loading} collapsible>
          <SearchField label="角色">
            <Select
              value={role}
              onChange={setRole}
              placeholder="全部"
              size="sm"
              options={[
                { value: 'admin', label: '管理员' },
                { value: 'editor', label: '设计者' },
                { value: 'viewer', label: '查看者' },
              ]}
            />
          </SearchField>
        </SearchBar>
      </div>

      <Demo title="Table · 企业级数据表格（批量选择、展开行、列排序、数据溢出省略与字符换行）">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-13 font-medium text-ink-2">表格密度：</span>
            <Segmented
              size="sm"
              value={tableSize}
              onChange={(v) => setTableSize(v as TableSize)}
              options={[
                { value: 'sm', label: '紧凑 (sm)' },
                { value: 'md', label: '标准 (md)' },
                { value: 'lg', label: '宽敞 (lg)' },
              ]}
            />
          </div>
          {selectedRowKeys.length > 0 ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-ink-3">已选 {selectedRowKeys.length} 项</span>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  toast.warning(`已批量删除 ${selectedRowKeys.length} 位成员`);
                  setSelectedRowKeys([]);
                }}
              >
                批量删除
              </Button>
              <Button size="sm" variant="outline" onClick={() => setSelectedRowKeys([])}>
                取消选择
              </Button>
            </div>
          ) : null}
        </div>

        <Table<Member>
          size={tableSize}
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys),
          }}
          expandable={{
            expandedRowRender: (row) => (
              <div className="grid grid-cols-2 gap-4 text-xs text-ink-2 sm:grid-cols-4">
                <div>
                  <span className="text-ink-3">工号：</span>ALU-{String(row.id).padStart(4, '0')}
                </div>
                <div>
                  <span className="text-ink-3">所属部门：</span>大数据平台研发部
                </div>
                <div>
                  <span className="text-ink-3">最后登录 IP：</span>10.12.88.{row.id + 10}
                </div>
                <div>
                  <span className="text-ink-3">授权范围：</span>大屏只读 / 数据集导出
                </div>
              </div>
            ),
          }}
          columns={[
            {
              key: 'id',
              title: '编号',
              dataIndex: 'id',
              width: 70,
              sorter: (a, b) => a.id - b.id,
            },
            { key: 'name', title: '成员', dataIndex: 'name', width: 100 },
            { key: 'role', title: '角色', dataIndex: 'role', width: 90 },
            {
              key: 'remark',
              title: '职责说明 (省略+悬停气泡)',
              dataIndex: 'remark',
              width: 170,
              ellipsis: true,
            },
            {
              key: 'token',
              title: 'API密钥 (Break-All)',
              dataIndex: 'token',
              width: 120,
              wrap: 'break-all',
            },
            {
              key: 'status',
              title: '状态',
              width: 80,
              render: (row) =>
                row.status === 1 ? (
                  <span className="font-medium text-success">启用</span>
                ) : (
                  <span className="text-ink-3">停用</span>
                ),
            },
            {
              key: 'updatedAt',
              title: '更新时间',
              dataIndex: 'updatedAt',
              width: 150,
              sorter: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
            },
            {
              key: 'ops',
              title: '操作',
              width: 120,
              render: (row) => (
                <div className="flex gap-2 text-13">
                  <button
                    type="button"
                    className="text-ink-brand hover:underline"
                    onClick={() => toast.info(`编辑 ${row.name}`)}
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    className="text-danger hover:underline"
                    onClick={() => toast.warning(`删除 ${row.name}`)}
                  >
                    删除
                  </button>
                </div>
              ),
            },
          ]}
          dataSource={rows}
          rowKey={(row) => row.id}
          loading={loading}
          striped
          footer={
            <Pagination
              page={page}
              pageSize={pageSize}
              total={MEMBERS.length}
              onChange={(p, s) => {
                setPage(p);
                setPageSize(s);
              }}
            />
          }
        />
      </Demo>

      <Demo title="EditableTable · 可编辑表格（行编辑、多控件映射、一键保存与添加行）">
        <EditableTable<MetricConfig>
          value={metrics}
          onChange={setMetrics}
          rowKey={(row) => row.id}
          recordCreatorProps={{
            record: () => ({
              id: `m_${Date.now()}`,
              name: '',
              category: '流量',
              quota: 100,
              alert: true,
              effectiveDate: '2026-09-07',
            }),
            creatorButtonText: '添加一条指标配置',
          }}
          editable={{
            onSave: async (_key, record) => {
              if (!record.name.trim()) {
                toast.warning('请输入指标名称');
                return false;
              }
              toast.success(`已保存指标：${record.name}`);
            },
            onDelete: async (_key, record) => {
              toast.warning(`已删除指标：${record.name}`);
            },
          }}
          columns={[
            {
              key: 'name',
              title: '指标名称',
              dataIndex: 'name',
              width: 200,
              valueType: 'text',
              fieldProps: { placeholder: '如：日活跃量' },
            },
            {
              key: 'category',
              title: '分类',
              dataIndex: 'category',
              width: 120,
              valueType: 'select',
              fieldProps: {
                options: [
                  { value: '流量', label: '流量' },
                  { value: '性能', label: '性能' },
                  { value: '告警', label: '告警' },
                  { value: '财务', label: '财务' },
                ],
              },
            },
            {
              key: 'quota',
              title: '阈值配额',
              dataIndex: 'quota',
              width: 130,
              valueType: 'number',
              fieldProps: { min: 0, max: 1000000 },
            },
            {
              key: 'alert',
              title: '预警通知',
              dataIndex: 'alert',
              width: 100,
              valueType: 'switch',
            },
            {
              key: 'effectiveDate',
              title: '生效日期',
              dataIndex: 'effectiveDate',
              width: 150,
              valueType: 'date',
            },
          ]}
        />
      </Demo>

      <Demo title="TabBar · 可关闭页签条（溢出横向滚动、关闭落点由调用方决定、右侧动作区）">
        <div className="space-y-4">
          <TabBar
            items={docTabs}
            activeKey={docTab}
            onChange={setDocTab}
            onClose={closeDocTab}
            extra={
              <Button size="sm" variant="default" icon="plus" onClick={addDocTab}>
                新建页签
              </Button>
            }
          />
          <div className="rounded border border-line bg-canvas p-4 text-13 text-ink-2">
            当前页签：<span className="font-medium text-ink">{docTab || '（全部关闭）'}</span>
            ，共 {docTabs.length} 个。超出容器宽度后横向滚动（滚动条已隐藏），激活项自动滚进视野；
            关闭激活项时由 <span className="text-ink">nextActiveTabKey</span> 落到右邻，关的是末项则回退左邻。
          </div>
        </div>
      </Demo>

      <div className="grid grid-cols-2 gap-6">
        <Demo title="Tabs · line / capsule 两种形态">
          <div className="space-y-4">
            <Tabs
              variant="line"
              activeKey={tab}
              onChange={setTab}
              items={[
                { key: 'all', label: '全部', count: 23 },
                { key: 'mine', label: '我创建的', count: 4 },
                { key: 'shared', label: '共享给我的', disabled: true },
              ]}
            />
            <Tabs
              variant="capsule"
              stretch
              activeKey={tab}
              onChange={setTab}
              items={[
                { key: 'all', label: '样式' },
                { key: 'mine', label: '数据' },
              ]}
            />
          </div>
        </Demo>

        <Demo title="Tree · 勾选联动授权树">
          <Tree
            checkable
            defaultExpandedAll
            checkedIds={checked}
            onCheckedChange={setChecked}
            nodes={[
              {
                id: 'sys',
                label: '系统管理',
                icon: 'settings',
                children: [
                  { id: 'u1', label: '用户管理', extra: 'system:user' },
                  { id: 'u2', label: '角色管理', extra: 'system:role' },
                ],
              },
              {
                id: 'bi',
                label: 'BI 应用',
                icon: 'dashboard',
                children: [
                  { id: 'b1', label: '大屏设计器', extra: 'bi:designer' },
                  { id: 'b2', label: '数据源', extra: 'bi:datasource', disabled: true },
                ],
              },
            ]}
          />
          <div className="mt-3 text-11 text-ink-3">已勾选：{checked.join('、') || '（空）'}</div>
        </Demo>
      </div>

      <SectionCard title="SectionCard" description="带标题/说明/操作区的分节卡片" icon="grid">
        <div className="text-13 text-ink-2">
          常用于设置页与配置面板；配合 Tabs(capsule) 可组成配置面板的页签骨架。
        </div>
      </SectionCard>

      <Demo title="PageContainer · 传统式页面容器（左侧标题+右侧按钮+主体+白底卡片+底色边距）">
        <div className="rounded-lg border border-dashed border-line">
          <PageContainer
            title="数据源管理"
            description="管理数据库连接配置、凭证与连通性检测"
            icon="database"
            actions={
              <div className="flex items-center gap-2">
                <Button variant="default" size="sm" icon="refresh">
                  刷新
                </Button>
                <Button variant="primary" size="sm" icon="plus" onClick={() => toast.info('点击新建数据源')}>
                  新建数据源
                </Button>
              </div>
            }
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 rounded border border-line bg-sunken p-3">
                <span className="text-12 font-medium text-ink">数据源名称</span>
                <input
                  type="text"
                  placeholder="请输入数据源名称搜索"
                  className="h-8 rounded border border-line bg-surface px-2.5 text-13 text-ink outline-none"
                  readOnly
                />
                <Button variant="primary" size="sm">查询</Button>
                <Button variant="default" size="sm">重置</Button>
              </div>
              <div className="rounded border border-line p-4 text-center text-13 text-ink-3">
                主体内容展示区（表格 / 图表 / 业务组件等）
              </div>
            </div>
          </PageContainer>
        </div>
      </Demo>
    </div>
  );
}
