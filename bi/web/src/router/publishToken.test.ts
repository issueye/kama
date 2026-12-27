/**
 * 投放门令牌解析单测（DOC-04 §3.19）。
 * 该函数是「免登录 / 登录态」两条链路的唯一分流开关：返回空串时必须回落旧链路，
 * 因此非法与缺失输入一律不得返回非空令牌。
 */
import { describe, expect, it } from 'vitest';
import { PUBLISH_TOKEN_PARAM, resolvePublishToken } from './publishToken';

/** 契约 §3.7：48 位小写十六进制 */
const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0';

describe('resolvePublishToken', () => {
  it('解析标准投放链接的 token', () => {
    expect(resolvePublishToken(`?token=${TOKEN}`)).toBe(TOKEN);
  });

  it('接受不带前导 ? 的 search，并兼容其余查询参数', () => {
    expect(resolvePublishToken(`token=${TOKEN}`)).toBe(TOKEN);
    expect(resolvePublishToken(`?from=wx&token=${TOKEN}&fullscreen=1`)).toBe(TOKEN);
  });

  it('URL 编码的令牌被解码', () => {
    expect(resolvePublishToken(`?token=${encodeURIComponent(TOKEN)}`)).toBe(TOKEN);
  });

  it('缺失 / 空值 / 纯空白一律返回空串（回落登录态链路）', () => {
    expect(resolvePublishToken('')).toBe('');
    expect(resolvePublishToken('?')).toBe('');
    expect(resolvePublishToken('?token=')).toBe('');
    expect(resolvePublishToken('?token=%20%20')).toBe('');
    expect(resolvePublishToken('?id=1&page=2')).toBe('');
  });

  it('去首尾空白，不校验长度与字符集（非法令牌交由服务端 B0541 判定）', () => {
    expect(resolvePublishToken('?token=%20deadbeef%20')).toBe('deadbeef');
  });

  it('参数名大小写敏感，仅认小写 token', () => {
    expect(resolvePublishToken(`?${PUBLISH_TOKEN_PARAM.toUpperCase()}=${TOKEN}`)).toBe('');
  });
});
