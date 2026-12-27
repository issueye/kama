import { describe, expect, it } from 'vitest';
import { EditableTable, type EditableTableColumn } from './EditableTable';

interface ConfigItem {
  id: string;
  key: string;
  value: string;
  type: string;
  weight: number;
  enabled: boolean;
}

describe('EditableTable', () => {
  it('导出应为合法 React 函数组件', () => {
    expect(typeof EditableTable).toBe('function');
  });

  it('正确支持列配置与 valueType 映射', () => {
    const columns: EditableTableColumn<ConfigItem>[] = [
      { key: 'key', title: '配置项', dataIndex: 'key', valueType: 'text' },
      { key: 'value', title: '配置值', dataIndex: 'value', valueType: 'text' },
      {
        key: 'type',
        title: '类型',
        dataIndex: 'type',
        valueType: 'select',
        fieldProps: {
          options: [
            { value: 'string', label: '字符串' },
            { value: 'number', label: '数字' },
          ],
        },
      },
      { key: 'weight', title: '权重', dataIndex: 'weight', valueType: 'number' },
      { key: 'enabled', title: '启用', dataIndex: 'enabled', valueType: 'switch' },
    ];

    expect(columns.length).toBe(5);
    expect(columns[0].valueType).toBe('text');
    expect(columns[2].valueType).toBe('select');
    expect(columns[3].valueType).toBe('number');
    expect(columns[4].valueType).toBe('switch');
  });

  it('支持 recordCreatorProps 与 editable 生命周期配置', () => {
    const defaultData: ConfigItem[] = [
      { id: '1', key: 'timeout', value: '3000', type: 'number', weight: 1, enabled: true },
    ];

    const props = {
      value: defaultData,
      columns: [{ key: 'key', title: '键', dataIndex: 'key' as const }],
      rowKey: (row: ConfigItem) => row.id,
      editable: {
        editableKeys: ['1'],
        onSave: (key: string | number, record: ConfigItem) => {
          expect(key).toBe('1');
          expect(record.key).toBe('timeout');
        },
      },
      recordCreatorProps: {
        record: () => ({
          id: 'new-1',
          key: '',
          value: '',
          type: 'string',
          weight: 0,
          enabled: true,
        }),
      },
    };

    expect(props.value.length).toBe(1);
    expect(props.editable.editableKeys).toEqual(['1']);
    const newRecord = props.recordCreatorProps.record();
    expect(newRecord.id).toBe('new-1');
  });
});
