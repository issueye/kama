/**
 * 控件共享样式（仅 ui 目录内部使用）。
 * 抽出来的目的：让 Input / Select / Textarea / NumberInput 的焦点环、禁用态、高度完全一致。
 */

/** 所有表单控件共用的基底：描边、圆角、焦点环、禁用态 */
export const CONTROL_BASE =
  'w-full rounded border border-line bg-surface text-13 text-ink transition-colors ' +
  'placeholder:text-ink-3/70 hover:border-line-strong ' +
  'focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 ' +
  'disabled:cursor-not-allowed disabled:border-line disabled:bg-canvas disabled:text-ink-3';

/** 控件高度档位：sm=筛选行内、md=默认、lg=登录页与主表单 */
export const CONTROL_SIZE = {
  sm: 'h-7 px-2',
  md: 'h-8 px-2.5',
  lg: 'h-10 px-3 text-sm',
} as const;

/** 错误态：红色描边 + 红色焦点环（用 danger 的文字档，浅描边档在错误态几乎不可见） */
export const CONTROL_INVALID =
  'border-danger hover:border-danger focus:border-danger focus:ring-danger/20';

export type ControlSize = keyof typeof CONTROL_SIZE;

/** 供 className 拼接：把尺寸档位映射成具体类名 */
export function controlClass(size: ControlSize): string {
  return CONTROL_SIZE[size];
}
