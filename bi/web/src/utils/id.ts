/**
 * 前端标识生成。
 * 只用于设计器新建组件的 tempId（DOC-04 §3.8 的「携带 tempId 而无 id 即新建」语义），
 * 不代表后端主键，也不参与任何接口鉴权。
 */

/** 时间戳段（36 进制）+ 随机段，保证同一毫秒内批量创建也不重复 */
function suffix(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${Date.now().toString(36)}${rand}`;
}

/** 生成组件临时 id：`w-` 前缀，便于与后端数字 id 区分与排查 */
export function tempId(prefix = 'w'): string {
  return `${prefix}-${suffix()}`;
}

/** 生成一次批量取数或一次性操作的 key */
export function uid(prefix = 'u'): string {
  return `${prefix}-${suffix()}`;
}

/** 是否是本工具生成的 tempId（设计器据此判断组件是否尚未落库） */
export function isTempId(id: string): boolean {
  return /^w-[0-9a-z]+$/.test(id);
}
