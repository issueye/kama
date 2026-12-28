/**
 * 设计者脚本检测（P1-6，风险 #7）：customScript 动作与事件管线 conditionScript
 * 会在投放页以页面权限执行。导入含脚本的屏前须提示审计；口径与后端
 * service.countCustomScripts 一致（递归扫描 option）。
 */
export function countCustomScripts(widgets: readonly { option?: unknown }[] | undefined): number {
  if (!widgets) return 0;
  return widgets.reduce((sum, w) => sum + countInValue(w?.option), 0);
}

function countInValue(v: unknown): number {
  if (Array.isArray(v)) return v.reduce((sum, child) => sum + countInValue(child), 0);
  if (v && typeof v === 'object') {
    const node = v as Record<string, unknown>;
    let n = 0;
    if (node.type === 'customScript' && typeof node.script === 'string' && node.script.trim() !== '') n += 1;
    if (typeof node.conditionScript === 'string' && node.conditionScript.trim() !== '') n += 1;
    for (const child of Object.values(node)) n += countInValue(child);
    return n;
  }
  return 0;
}
