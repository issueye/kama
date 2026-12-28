import { describe, expect, it } from 'vitest';
import { countCustomScripts } from './screenScript';

describe('countCustomScripts（P1-6 导入脚本提示）', () => {
  it('数出 customScript 动作与 conditionScript', () => {
    const widgets = [
      { option: { events: [{ event: 'click', actions: [{ type: 'customScript', script: "ctx.toast('x')" }] }] } },
      { option: { pipeline: { rules: [{ conditionScript: 'packet.value > 1', actions: [] }] } } },
      { option: { title: { show: true } } },
    ];
    expect(countCustomScripts(widgets)).toBe(2);
  });

  it('空脚本与无脚本不计数', () => {
    expect(countCustomScripts([{ option: { events: [{ actions: [{ type: 'customScript', script: '  ' }] }] } }])).toBe(0);
    expect(countCustomScripts([])).toBe(0);
    expect(countCustomScripts(undefined)).toBe(0);
  });
});
