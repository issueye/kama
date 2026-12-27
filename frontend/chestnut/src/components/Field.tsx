import { useId, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Icon } from './Icon';

export interface FieldProps {
  /** 表单值对应的字段名，用于生成 htmlFor（与子控件的 id 关联，满足无障碍要求） */
  name?: string;
  label?: ReactNode;
  /** 显示必填星号 */
  required?: boolean;
  /** 标签右侧的补充说明（如「留空表示不修改」） */
  hint?: ReactNode;
  /** 错误消息：非空时控件描边变红并在下方显示 */
  error?: ReactNode;
  labelClassName?: string;
  className?: string;
  children?: ReactNode;
}

/**
 * 表单字段包裹器：label + 控件 + 提示/错误。
 * 约定：所有非按钮类控件都应放在 Field 里，保证 label 可见（DOC-03 §8 无障碍）。
 */
export function Field({
  name,
  label,
  required,
  hint,
  error,
  labelClassName,
  className,
  children,
}: FieldProps) {
  const autoId = useId();
  const controlId = name ? `field-${name}` : autoId;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label ? (
        <label
          htmlFor={controlId}
          className={cn(
            'flex items-center gap-1 text-13 font-medium text-ink-2 whitespace-nowrap',
            error ? 'text-danger' : undefined,
            labelClassName,
          )}
        >
          {required ? <span className="text-danger shrink-0">*</span> : null}
          {label}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="flex items-start gap-1 text-xs leading-relaxed text-danger">
          <Icon name="warning" size={13} className="mt-px shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </p>
      ) : hint ? (
        <p className="text-xs leading-relaxed text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

/**
 * Field 内部用 `field-${name}` 关联 label 与控件。
 * 页面若在 Field 之外手写 label（如自定义排版），调用本函数得到同一个 id，避免两边写死字符串。
 */
export function fieldId(name: string): string {
  return `field-${name}`;
}
