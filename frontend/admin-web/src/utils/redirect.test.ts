import { describe, expect, it } from 'vitest';
import { safeRedirect } from './redirect';

describe('safeRedirect（登录回跳安全）', () => {
  it('只允许站内相对路径', () => {
    expect(safeRedirect('/licenses?page=2')).toBe('/licenses?page=2');
    expect(safeRedirect('https://evil.example/x')).toBe('/');
    expect(safeRedirect('//evil.example/x')).toBe('/');
    expect(safeRedirect(null)).toBe('/');
    expect(safeRedirect('')).toBe('/');
  });
  it('剥离 token 查询参数与 hash', () => {
    expect(safeRedirect('/cb?access_token=abc&next=/a')).toBe('/cb?next=%2Fa');
    expect(safeRedirect('/cb#id_token=abc')).toBe('/cb');
    expect(safeRedirect('/cb#section')).toBe('/cb#section');
  });
});
