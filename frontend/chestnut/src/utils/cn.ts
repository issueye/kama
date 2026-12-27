/**
 * className 合并助手（无第三方依赖）。
 * 只处理「falsy 过滤 + 空格拼接」，不做 Tailwind 冲突消解：
 * 组件内部靠 variant 表保证同一维度（如内边距、圆角）只出现一次，调用方传入的类只用于追加语义。
 */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
