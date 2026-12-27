import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '../utils/cn';
import { useTheme } from '../theme';
import { CONTROL_BASE, controlClass, CONTROL_INVALID, type ControlSize } from './internal';
import { fieldId } from './Field';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** 高度档位：sm=筛选行、md=默认、lg=登录页；缺省跟随全局主题尺寸 */
  size?: ControlSize;
  /** 校验失败态：红色描边（消息由 Field 呈现） */
  invalid?: boolean;
  /** 配合 Field 使用的字段名，自动生成关联 id */
  name?: string;
}

/**
 * 单行文本输入。不传 value 即非受控。
 * 需要前缀图标或尾部按钮时，外层套一个 `relative` 容器自行绝对定位
 * （见 components/common/SearchBar 与登录页的口令显隐），保持本组件的 className 语义单一。
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size, invalid, className, name, id, type = 'text', ...rest },
  ref,
) {
  const theme = useTheme();
  const resolvedSize = size ?? theme.size ?? 'md';

  return (
    <input
      ref={ref}
      id={id ?? (name ? fieldId(name) : undefined)}
      type={type}
      aria-invalid={invalid || undefined}
      className={cn(CONTROL_BASE, controlClass(resolvedSize), invalid && CONTROL_INVALID, className)}
      {...rest}
    />
  );
});
