/**
 * 撤销重做快照栈（DOC-03 §4.2）：只记录 widgets + screen 两段，深度 50。
 * 两级合并：
 * - 显式 batch（beginBatch/endBatch）：期间的连续 push 合并为一个快照；
 * - 语义 coalesce（M36）：相同 mergeKey 且距上次 push 在 COALESCE_WINDOW_MS 内的连续 push
 *   替换栈顶而非新增，让「面板里连续输入同一个属性」只占一步撤销。
 * 快照为浅拷贝：全链路 widget/option 更新均为不可变写法（无原地赋值），
 * 因此共享未变对象是安全的，且省掉每步一次全量深克隆。
 */
import type { ScreenMeta } from '@/types/screen';
import type { Widget } from '@/types/widget';

export interface EditorSnapshot {
  widgets: Widget[];
  screen: ScreenMeta | null;
}

const MAX_DEPTH = 50;
/** 同语义键连续改动的合并时间窗；超过则开新的撤销步 */
export const COALESCE_WINDOW_MS = 500;

/** 浅拷贝：数组换新引用防止外部 push 影响栈内，元素与 screen 共享（不可变前提下安全） */
function snap(snapshot: EditorSnapshot): EditorSnapshot {
  return { widgets: [...snapshot.widgets], screen: snapshot.screen };
}

export class HistoryStack {
  private stack: EditorSnapshot[] = [];
  private index = -1;
  private batching = false;
  private batchOpened = false;
  private lastKey: string | null = null;
  private lastPushAt = 0;

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.stack.length - 1;
  }

  clear(initial?: EditorSnapshot): void {
    this.stack = initial ? [snap(initial)] : [];
    this.index = initial ? 0 : -1;
    this.batching = false;
    this.batchOpened = false;
    this.lastKey = null;
    this.lastPushAt = 0;
  }

  beginBatch(): void {
    this.batching = true;
    this.batchOpened = false;
  }

  endBatch(): void {
    this.batching = false;
    this.batchOpened = false;
    // 批量结束后不让下一次 push 误并入批内那一步
    this.lastKey = null;
  }

  /**
   * 提交一份新快照。
   * mergeKey 非空时启用语义合并：与上一步同键且在时间窗内则替换栈顶。
   * 显式 batch 的优先级更高（batch 期间恒合并，不看 mergeKey）。
   */
  push(snapshot: EditorSnapshot, mergeKey?: string): void {
    const now = Date.now();
    if (this.batching && this.batchOpened && this.index >= 0) {
      this.stack[this.index] = snap(snapshot);
      this.lastPushAt = now;
      return;
    }
    if (this.batching) {
      this.batchOpened = true;
    } else if (
      mergeKey !== undefined &&
      mergeKey !== '' &&
      mergeKey === this.lastKey &&
      now - this.lastPushAt <= COALESCE_WINDOW_MS &&
      // 只在栈顶合并：撤销到中间后再改动必须开新步（否则会篡改历史）
      this.index === this.stack.length - 1 &&
      this.index > 0
    ) {
      this.stack[this.index] = snap(snapshot);
      this.lastPushAt = now;
      return;
    }
    // 丢弃撤销分支
    this.stack = this.stack.slice(0, this.index + 1);
    this.stack.push(snap(snapshot));
    if (this.stack.length > MAX_DEPTH) this.stack.shift();
    this.index = this.stack.length - 1;
    this.lastKey = mergeKey ?? null;
    this.lastPushAt = now;
  }

  undo(): EditorSnapshot | null {
    if (!this.canUndo) return null;
    this.index -= 1;
    // 跨越撤销边界后不再与改动前的那一步合并
    this.lastKey = null;
    const target = this.stack[this.index];
    return target ? snap(target) : null;
  }

  redo(): EditorSnapshot | null {
    if (!this.canRedo) return null;
    this.index += 1;
    this.lastKey = null;
    const target = this.stack[this.index];
    return target ? snap(target) : null;
  }
}
