import { describe, expect, it } from 'vitest';
import { applyListQuery, parseListQuery, resetListQuery } from './listQuery';

/** 列表页最常见的默认形状（与 screen-list 一致） */
const DEFAULTS = { page: 1, pageSize: 12, name: undefined as string | undefined, status: undefined as string | undefined };

describe('parseListQuery', () => {
  it('空 query 返回全默认值，且不与 defaults 共享引用', () => {
    const value = parseListQuery(DEFAULTS, '');
    expect(value).toEqual({ page: 1, pageSize: 12, name: undefined, status: undefined });
    expect(value).not.toBe(DEFAULTS);
  });

  it('接受带前导 ? 与不带前导 ? 两种写法', () => {
    expect(parseListQuery(DEFAULTS, '?page=3').page).toBe(3);
    expect(parseListQuery(DEFAULTS, 'page=3').page).toBe(3);
  });

  it('数字键回读为 number，非法数字回落默认值', () => {
    expect(parseListQuery(DEFAULTS, 'page=4&pageSize=50')).toMatchObject({ page: 4, pageSize: 50 });
    expect(parseListQuery(DEFAULTS, 'page=abc&pageSize=').page).toBe(1);
    expect(parseListQuery(DEFAULTS, 'page=abc&pageSize=').pageSize).toBe(12);
  });

  it('字符串键原样回读；未声明的键不进入结果', () => {
    const value = parseListQuery(DEFAULTS, 'name=大屏&token=xyz');
    expect(value.name).toBe('大屏');
    expect(Object.keys(value)).toEqual(['page', 'pageSize', 'name', 'status']);
  });

  it('默认值为 undefined 的键：URL 没有则 undefined，有则取字符串', () => {
    expect(parseListQuery(DEFAULTS, '').status).toBeUndefined();
    expect(parseListQuery(DEFAULTS, 'status=published').status).toBe('published');
  });

  it('布尔键按字面量回读，垃圾值回落默认值', () => {
    const defaults = { onlyMine: false };
    expect(parseListQuery(defaults, 'onlyMine=true').onlyMine).toBe(true);
    expect(parseListQuery(defaults, 'onlyMine=false').onlyMine).toBe(false);
    expect(parseListQuery(defaults, 'onlyMine=yes').onlyMine).toBe(false);
  });
});

describe('applyListQuery', () => {
  it('打补丁后返回新 query 字符串；等于默认值的键不落 URL', () => {
    expect(applyListQuery(DEFAULTS, '', { page: 1 })).toBe('');
    expect(applyListQuery(DEFAULTS, '', { page: 2 })).toBe('page=2');
  });

  it('保留非本层声明的参数（如投放令牌），且保持原有次序', () => {
    expect(applyListQuery(DEFAULTS, 'token=abc', { page: 2 })).toBe('token=abc&page=2');
    expect(applyListQuery(DEFAULTS, 'token=abc&page=2', { name: 'x' })).toBe('token=abc&page=2&name=x');
  });

  it('显式写 undefined / 空串 = 清掉该筛选', () => {
    expect(applyListQuery(DEFAULTS, 'name=a&status=published', { name: undefined })).toBe('status=published');
    expect(applyListQuery(DEFAULTS, 'name=a&status=published', { status: '' })).toBe('name=a');
  });

  it('在已有 query 上累加而不是覆盖', () => {
    expect(applyListQuery(DEFAULTS, 'page=3&name=a', { status: 'published' })).toBe('page=3&name=a&status=published');
  });

  it('中文与特殊字符按 URL 编码写入', () => {
    const out = applyListQuery(DEFAULTS, '', { name: '实时 动态&x' });
    expect(new URLSearchParams(out).get('name')).toBe('实时 动态&x');
  });

  it('patch 里出现未声明的键时忽略它（URL 只由 defaults 的键构成）', () => {
    const out = applyListQuery(DEFAULTS, 'token=abc', { page: 2, extra: 'x' } as never);
    expect(out).toBe('token=abc&page=2');
  });

  it('幂等：同样的补丁重复应用结果不变（便于断言与调试）', () => {
    const once = applyListQuery(DEFAULTS, '', { page: 2, name: 'a' });
    expect(applyListQuery(DEFAULTS, once, { page: 2, name: 'a' })).toBe(once);
  });
});

describe('resetListQuery', () => {
  it('清掉本层全部键，非本层参数保留', () => {
    expect(resetListQuery(DEFAULTS, 'token=abc&page=3&name=a&status=published')).toBe('token=abc');
    expect(resetListQuery(DEFAULTS, 'page=3')).toBe('');
  });
});
