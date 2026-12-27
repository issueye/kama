import { useState, useId, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { DatePicker } from './DatePicker';
import { Icon } from './Icon';
import { Input } from './Input';
import { NumberInput } from './NumberInput';
import { Select, type SelectOption } from './Select';
import { Switch } from './Switch';
import { Table, type TableColumn, type TableProps } from './Table';
import { useLocaleText } from '../locale';

export type EditableValueType = 'text' | 'number' | 'select' | 'switch' | 'date';

export interface EditableTableColumn<T> extends Omit<TableColumn<T>, 'render'> {
  /** 单元格编辑控件类型，默认为 'text' */
  valueType?: EditableValueType;
  /** 是否允许编辑，默认 true */
  editable?: boolean | ((row: T, index: number) => boolean);
  /** 传递给内置输入控件的属性（如 Select 的 options，NumberInput 的 min/max） */
  fieldProps?: Record<string, unknown>;
  /** 自定义编辑态输入控件渲染 */
  renderFormItem?: (schema: {
    value: unknown;
    onChange: (val: unknown) => void;
    row: T;
    index: number;
    column: EditableTableColumn<T>;
  }) => ReactNode;
  /** 自定义非编辑态下的展示内容渲染 */
  render?: (row: T, index: number) => ReactNode;
}

export interface RecordCreatorProps<T> {
  /** 插入位置，默认 'bottom' */
  position?: 'top' | 'bottom';
  /** 生成新行初始数据的工厂函数 */
  record: () => T;
  /** 按钮文案，默认 '添加一行数据' */
  creatorButtonText?: ReactNode;
  /** 是否禁用添加按钮 */
  disabled?: boolean;
}

export interface EditableRowConfig<T> {
  /** 当前处于编辑状态的行 key 集合 */
  editableKeys?: (string | number)[];
  /** 正在编辑中的行 key 发生变化时的回调 */
  onChange?: (editableKeys: (string | number)[]) => void;
  /** 保存行回调，返回 false 或 throw 会阻止退出编辑 */
  onSave?: (
    key: string | number,
    record: T,
    originRecord: T,
  ) => Promise<boolean | void> | boolean | void;
  /** 取消编辑回调 */
  onCancel?: (key: string | number, record: T) => void;
  /** 删除行回调，返回 false 或 throw 会阻止删除 */
  onDelete?: (key: string | number, record: T) => Promise<boolean | void> | boolean | void;
  /** 内置操作列配置，传 false 可关闭默认操作列 */
  actionColumn?:
    | boolean
    | {
        title?: ReactNode;
        width?: number | string;
        fixed?: 'right';
        render?: (
          row: T,
          actions: {
            isEditing: boolean;
            save: () => Promise<void>;
            cancel: () => void;
            delete: () => Promise<void>;
            edit: () => void;
          },
        ) => ReactNode;
      };
}

export interface EditableTableProps<T>
  extends Omit<TableProps<T>, 'columns' | 'dataSource'> {
  columns: EditableTableColumn<T>[];
  /** 受控数据源 */
  value?: T[];
  /** 数据源变化回调 */
  onChange?: (value: T[]) => void;
  /** 非受控默认数据源 */
  defaultValue?: T[];
  /** 行编辑生命周期与行为配置 */
  editable?: EditableRowConfig<T>;
  /** 底部快捷添加一行配置，传 false 可关闭 */
  recordCreatorProps?: RecordCreatorProps<T> | false;
}

/**
 * 可编辑表格（EditableTable）：
 * - 支持字段控件类型映射（valueType: 'text' | 'number' | 'select' | 'switch' | 'date'）；
 * - 行编辑生命周期（进入编辑、保存、取消回退、删除确认）；
 * - 自动生成标准操作列（「编辑 / 保存 / 取消 / 删除」）；
 * - 底部一键「+ 添加一行数据」构建器；
 * - 零外部运行时依赖，设计体系 Token 驱动。
 */
export function EditableTable<T>({
  columns,
  value,
  onChange,
  defaultValue = [],
  rowKey,
  editable,
  recordCreatorProps,
  footer,
  className,
  ...restProps
}: EditableTableProps<T>) {
  const t = useLocaleText();
  const uniquePrefix = useId();

  // 1. 数据源状态（受控优先）
  const [internalData, setInternalData] = useState<T[]>(defaultValue);
  const data = value ?? internalData;

  const updateData = (nextData: T[]) => {
    if (value === undefined) {
      setInternalData(nextData);
    }
    onChange?.(nextData);
  };

  // 2. 编辑行状态（受控优先）
  const [internalEditingKeys, setInternalEditingKeys] = useState<(string | number)[]>([]);
  const editingKeys = editable?.editableKeys ?? internalEditingKeys;

  const setEditingKeys = (nextKeys: (string | number)[]) => {
    if (editable?.editableKeys === undefined) {
      setInternalEditingKeys(nextKeys);
    }
    editable?.onChange?.(nextKeys);
  };

  // 3. 编辑缓存缓冲区：保存未点击「保存」前的临时草稿修改
  const [editBuffer, setEditBuffer] = useState<Record<string | number, T>>({});
  // 记录刚刚新增的临时行 key（若点击取消则自动从表格中彻底移除）
  const [newRowKeys, setNewRowKeys] = useState<Set<string | number>>(new Set());
  // 异步操作 loading 状态
  const [savingKeys, setSavingKeys] = useState<Set<string | number>>(new Set());

  // 进入编辑态
  const handleStartEdit = (key: string | number, row: T) => {
    setEditBuffer((prev) => ({ ...prev, [key]: { ...row } }));
    if (!editingKeys.includes(key)) {
      setEditingKeys([...editingKeys, key]);
    }
  };

  // 取消编辑态
  const handleCancelEdit = (key: string | number, row: T) => {
    // 移除草稿缓存
    setEditBuffer((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    // 如果该行是刚新增且未保存过的临时行，直接从列表中剔除
    if (newRowKeys.has(key)) {
      setNewRowKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      const filtered = data.filter((item, index) => rowKey(item, index) !== key);
      updateData(filtered);
    }

    setEditingKeys(editingKeys.filter((k) => k !== key));
    editable?.onCancel?.(key, row);
  };

  // 保存当前行
  const handleSaveRow = async (key: string | number, originRecord: T) => {
    const draft = editBuffer[key] ?? originRecord;
    try {
      setSavingKeys((prev) => new Set(prev).add(key));
      const canSave = await editable?.onSave?.(key, draft, originRecord);
      if (canSave === false) return;

      // 提交修改到主数据源
      const nextData = data.map((item, index) =>
        rowKey(item, index) === key ? draft : item,
      );
      updateData(nextData);

      // 清理草稿与新增标记
      setEditBuffer((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setNewRowKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setEditingKeys(editingKeys.filter((k) => k !== key));
    } finally {
      setSavingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  // 删除当前行
  const handleDeleteRow = async (key: string | number, row: T) => {
    try {
      setSavingKeys((prev) => new Set(prev).add(key));
      const canDelete = await editable?.onDelete?.(key, row);
      if (canDelete === false) return;

      const nextData = data.filter((item, index) => rowKey(item, index) !== key);
      updateData(nextData);

      setEditBuffer((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setEditingKeys(editingKeys.filter((k) => k !== key));
    } finally {
      setSavingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  // 草稿字段变化
  const handleCellChange = (
    key: string | number,
    dataIndex: keyof T,
    val: unknown,
    originRow: T,
  ) => {
    setEditBuffer((prev) => {
      const currentDraft = prev[key] ?? { ...originRow };
      return {
        ...prev,
        [key]: {
          ...currentDraft,
          [dataIndex]: val,
        },
      };
    });
  };

  // 4. 新增一行
  const handleAddRow = () => {
    if (!recordCreatorProps || recordCreatorProps.disabled) return;
    const initialRecord = recordCreatorProps.record();
    // 检查或自动补上唯一的临时 key
    const currentLen = data.length;
    let initialKey = rowKey(initialRecord, currentLen);
    if (!initialKey) {
      initialKey = `${uniquePrefix}-new-${Date.now()}`;
      (initialRecord as Record<string, unknown>).id = initialKey;
    }

    const pos = recordCreatorProps.position ?? 'bottom';
    const nextData = pos === 'top' ? [initialRecord, ...data] : [...data, initialRecord];
    updateData(nextData);

    // 激活编辑与草稿
    setNewRowKeys((prev) => new Set(prev).add(initialKey));
    setEditBuffer((prev) => ({ ...prev, [initialKey]: { ...initialRecord } }));
    setEditingKeys([...editingKeys, initialKey]);
  };

  // 5. 构建增强后的 Table 列
  const processedColumns: TableColumn<T>[] = columns.map((col) => {
    const isColumnEditable = col.editable !== false;

    return {
      ...col,
      render: (row, index) => {
        const key = rowKey(row, index);
        const isEditing = editingKeys.includes(key);
        const canEdit =
          typeof col.editable === 'function' ? col.editable(row, index) : isColumnEditable;

        // 非编辑态或该列禁止编辑：正常展示
        if (!isEditing || !canEdit || !col.dataIndex) {
          if (col.render) return col.render(row, index);
          const rawVal = col.dataIndex ? row[col.dataIndex] : undefined;
          if (typeof rawVal === 'boolean') {
            return rawVal ? (
              <span className="font-medium text-success">是</span>
            ) : (
              <span className="text-ink-3">否</span>
            );
          }
          return (String(rawVal ?? '') || '-');
        }

        // 编辑态：从草稿或原始行中获取当前值
        const currentDraft = editBuffer[key] ?? row;
        const cellValue = currentDraft[col.dataIndex];
        const onValueChange = (newVal: unknown) => {
          if (col.dataIndex) {
            handleCellChange(key, col.dataIndex, newVal, row);
          }
        };

        // 自定义编辑控件渲染
        if (col.renderFormItem) {
          return col.renderFormItem({
            value: cellValue,
            onChange: onValueChange,
            row: currentDraft,
            index,
            column: col,
          });
        }

        // 内置控件映射
        const valueType = col.valueType ?? 'text';
        const fieldProps = col.fieldProps ?? {};

        switch (valueType) {
          case 'number':
            return (
              <NumberInput
                size="sm"
                value={typeof cellValue === 'number' ? cellValue : undefined}
                onChange={onValueChange}
                {...fieldProps}
              />
            );
          case 'select':
            return (
              <Select
                size="sm"
                value={String(cellValue ?? '')}
                onChange={onValueChange}
                options={(fieldProps.options as SelectOption[]) ?? []}
                {...fieldProps}
              />
            );
          case 'switch':
            return (
              <div className="flex items-center">
                <Switch
                  checked={Boolean(cellValue)}
                  onChange={onValueChange}
                  {...fieldProps}
                />
              </div>
            );
          case 'date':
            return (
              <DatePicker
                value={typeof cellValue === 'string' ? cellValue : ''}
                onChange={(d) => onValueChange(d ?? '')}
                {...fieldProps}
              />
            );
          case 'text':
          default:
            return (
              <Input
                size="sm"
                value={String(cellValue ?? '')}
                onChange={(e) => onValueChange(e.target.value)}
                {...fieldProps}
              />
            );
        }
      },
    };
  });

  // 6. 追加内置操作列（如启用）
  const actionConfig = editable?.actionColumn;
  if (actionConfig !== false) {
    const configObj = typeof actionConfig === 'object' ? actionConfig : {};

    processedColumns.push({
      key: '_editable_action_',
      title: configObj.title ?? t('editableTable.actions'),
      width: configObj.width ?? 130,
      fixed: configObj.fixed ?? 'right',
      render: (row, index) => {
        const key = rowKey(row, index);
        const isEditing = editingKeys.includes(key);
        const isSaving = savingKeys.has(key);

        const actions = {
          isEditing,
          save: () => handleSaveRow(key, row),
          cancel: () => handleCancelEdit(key, row),
          delete: () => handleDeleteRow(key, row),
          edit: () => handleStartEdit(key, row),
        };

        if (configObj.render) {
          return configObj.render(row, actions);
        }

        if (isEditing) {
          return (
            <div className="flex items-center gap-2 text-13">
              <button
                type="button"
                disabled={isSaving}
                onClick={actions.save}
                className="font-medium text-ink-brand hover:underline disabled:opacity-50"
              >
                {isSaving ? t('common.saving') : t('common.save')}
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={actions.cancel}
                className="text-ink-2 hover:text-ink hover:underline disabled:opacity-50"
              >
                {t('common.cancel')}
              </button>
            </div>
          );
        }

        return (
          <div className="flex items-center gap-2 text-13">
            <button
              type="button"
              onClick={actions.edit}
              className="text-ink-brand hover:underline"
            >
              {t('common.edit')}
            </button>
            <button
              type="button"
              onClick={actions.delete}
              className="text-danger hover:underline"
            >
              {t('common.delete')}
            </button>
          </div>
        );
      },
    });
  }

  // 7. 渲染底部添加一行构建器
  const renderFooter = () => {
    if (!recordCreatorProps) return footer;

    return (
      <div className="space-y-3">
        <button
          type="button"
          disabled={recordCreatorProps.disabled}
          onClick={handleAddRow}
          className={cn(
            'flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-line py-2 text-13 text-ink-2 transition-all select-none',
            'hover:border-brand hover:bg-brand-subtle/30 hover:text-ink-brand active:bg-brand-subtle/50',
            'disabled:cursor-not-allowed disabled:opacity-50',
          )}
        >
          <Icon name="plus" size={14} />
          <span>{recordCreatorProps.creatorButtonText ?? t('editableTable.addRow')}</span>
        </button>
        {footer}
      </div>
    );
  };

  return (
    <Table<T>
      columns={processedColumns}
      dataSource={data}
      rowKey={rowKey}
      footer={renderFooter()}
      className={className}
      {...restProps}
    />
  );
}
