import { describe, expect, it } from 'vitest';
import { isTempId, tempId, uid } from './id';

describe('tempId/uid', () => {
  it('前缀与批量唯一', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => tempId()));
    expect(ids.size).toBe(1000);
    expect(isTempId([...ids][0]!)).toBe(true);
    expect(isTempId('123')).toBe(false);
    expect(uid('op')).toMatch(/^op-[0-9a-z]+$/);
  });
});
