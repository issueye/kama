/**
 * LLM 网关品牌标识。
 * 图形语义：圆角对话气泡（LLM 对话）+ 气泡尾部分叉出的三条支路（网关路由：
 * 一个入口分发到多模型/多供应商），入口节点实心强调「汇聚→分发」。
 * 单色线性风格，跟随 currentColor，可嵌入品牌底/深色底/浅色底任意场景，随主题 token 自动换色。
 * 几何约束遵循 DOC-05 §10：纯几何线条、无插画无渐变；描边圆头与 Icon 一致（§图标）。
 */
export interface BrandLogoProps {
  /** 渲染尺寸（px），默认 24 */
  size?: number;
  /** 描边宽度，默认 2.2（32 视口刻度） */
  strokeWidth?: number;
  className?: string;
  /** 无障碍：有文本语境时传空串标记为装饰性图形 */
  'aria-label'?: string;
}

export function BrandLogo({ size = 24, strokeWidth = 2.2, className, 'aria-label': ariaLabel }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={ariaLabel ? undefined : true}
      role={ariaLabel ? 'img' : undefined}
    >
      {/* 对话气泡：左上圆角矩形 + 左下气泡尾（指向入口节点） */}
      <path d="M6 5.5h20a3.5 3.5 0 0 1 3.5 3.5v9a3.5 3.5 0 0 1-3.5 3.5H13l-4.5 5v-5H6A3.5 3.5 0 0 1 2.5 18V9A3.5 3.5 0 0 1 6 5.5Z" />
      {/* 网关入口节点：气泡内的汇聚点 */}
      <circle cx="10.5" cy="13.5" r="2" fill="currentColor" stroke="none" />
      {/* 三条分发支路：汇聚 → 多模型 */}
      <path d="M12.5 13.5h4.5m0 0c2.8 0 2.6-3.5 5.5-3.5m-5.5 3.5c2.8 0 2.4 3.5 5.5 3.5m-5.5-3.5H23" />
      {/* 支路端点：模型节点 */}
      <circle cx="25" cy="10" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="25" cy="17" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="23" cy="13.5" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}
