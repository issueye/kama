import { forwardRef, type TextareaHTMLAttributes } from 'react';
import { cn } from '../utils/cn';
import { CONTROL_BASE, CONTROL_INVALID } from './internal';
import { fieldId } from './Field';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** 校验失败态 */
  invalid?: boolean;
  /** 配合 Field 使用的字段名 */
  name?: string;
  /**
   * 行数。默认 3；
   * SQL 编辑器一类场景传大值并配合 className="font-mono" 使用。
   */
  rows?: number;
}

/** 多行文本。不做自动增高：设计器与表单里稳定高度更易对齐 */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, className, name, id, rows = 3, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      id={id ?? (name ? fieldId(name) : undefined)}
      rows={rows}
      aria-invalid={invalid || undefined}
      className={cn(
        CONTROL_BASE,
        'min-h-0 resize-y px-2.5 py-2 leading-relaxed',
        invalid && CONTROL_INVALID,
        className,
      )}
      {...rest}
    />
  );
});
