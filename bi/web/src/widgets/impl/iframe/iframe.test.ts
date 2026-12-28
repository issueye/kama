import { describe, expect, it } from 'vitest';
import { IFRAME_SANDBOX } from './index';

// P1-6：allow-scripts 与 allow-same-origin 并存时，被嵌页面可移除自身 sandbox
// 并访问父页同源存储；必须去掉 allow-same-origin（不透明源隔离）。
describe('iframe sandbox（P1-6）', () => {
  it('不含 allow-same-origin，保留脚本/弹窗/表单能力', () => {
    expect(IFRAME_SANDBOX).not.toContain('allow-same-origin');
    expect(IFRAME_SANDBOX).toContain('allow-scripts');
  });
});
