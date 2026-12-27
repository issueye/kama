/** HTML 转义（纯函数，无 leaflet 依赖）：散点/飞线的动态值（来自数据集，内容不可信）进 innerHTML 前必须转义 */
export function escapeHtml(v: unknown): string {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
