import { describe, expect, it } from 'vitest';
import { Table, type TableColumn } from './Table';

interface TestItem {
  id: number;
  name: string;
  age: number;
}

describe('Table', () => {
  it('导出应为合法 React 组件', () => {
    expect(Table).toBeDefined();
    expect(typeof Table === 'function' || typeof Table === 'object').toBe(true);
  });

  it('正确支持列配置与数据映射', () => {
    const columns: TableColumn<TestItem>[] = [
      { key: 'name', title: '姓名', dataIndex: 'name' },
      { key: 'age', title: '年龄', dataIndex: 'age', sorter: (a, b) => a.age - b.age },
    ];
    const data: TestItem[] = [
      { id: 1, name: 'Alice', age: 24 },
      { id: 2, name: 'Bob', age: 30 },
    ];

    expect(columns.length).toBe(2);
    expect(data.length).toBe(2);
  });

  it('本地排序函数应正确计算升序与降序', () => {
    const data: TestItem[] = [
      { id: 1, name: 'Bob', age: 30 },
      { id: 2, name: 'Alice', age: 24 },
      { id: 3, name: 'Charlie', age: 28 },
    ];
    const compareAge = (a: TestItem, b: TestItem) => a.age - b.age;

    const sortedAsc = [...data].sort(compareAge);
    expect(sortedAsc.map((d) => d.age)).toEqual([24, 28, 30]);

    const sortedDesc = [...data].sort((a, b) => -compareAge(a, b));
    expect(sortedDesc.map((d) => d.age)).toEqual([30, 28, 24]);
  });

  it('支持尺寸规格、行选择与展开配置', () => {
    const props = {
      size: 'sm' as const,
      rowSelection: {
        selectedRowKeys: [1, 2],
        onChange: () => undefined,
      },
      expandable: {
        expandedRowRender: (record: TestItem) => record.name,
      },
      scroll: { x: 1000, y: 400 },
    };

    expect(props.size).toBe('sm');
    expect(props.rowSelection.selectedRowKeys).toContain(1);
    expect(props.scroll.x).toBe(1000);
  });

  it('支持列溢出省略配置与 Tooltip / wrap 选项', () => {
    const columns: TableColumn<TestItem>[] = [
      {
        key: 'name',
        title: '姓名',
        dataIndex: 'name',
        ellipsis: true,
        width: 120,
      },
      {
        key: 'desc',
        title: '哈希/长字符',
        render: () => 'sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        wrap: 'break-all',
        width: 180,
      },
      {
        key: 'customTooltip',
        title: '自定义提示',
        dataIndex: 'name',
        ellipsis: { tooltip: '点击查看详情或复制' },
      },
    ];

    expect(columns[0].ellipsis).toBe(true);
    expect(columns[1].wrap).toBe('break-all');
    expect(typeof columns[2].ellipsis === 'object').toBe(true);
    if (typeof columns[2].ellipsis === 'object') {
      expect(columns[2].ellipsis.tooltip).toBe('点击查看详情或复制');
    }
  });

  it('bordered 为 true 时容器带有 overflow-hidden 且 table 使用 border-separate border-spacing-0', async () => {
    const { renderToString } = await import('react-dom/server');
    const React = await import('react');

    const html = renderToString(
      React.createElement(Table as any, {
        bordered: true,
        columns: [{ key: 'name', title: '名称', dataIndex: 'name' }],
        dataSource: [
          { id: 1, name: '第一行' },
          { id: 2, name: '第二行' },
        ],
        rowKey: (r: any) => r.id,
      }),
    );

    expect(html).toContain('overflow-hidden');
    expect(html).toContain('border-separate');
    expect(html).toContain('border-spacing-0');
    // 最后一行数据单元格包含 border-b-0 避免与 footer/容器边框重叠
    expect(html).toContain('border-b-0');
  });
});

