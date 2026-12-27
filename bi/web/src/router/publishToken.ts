/**
 * 投放令牌解析（DOC-04 §3.19）：投放链接形如 `/screen/{codeOrId}/view?token=<publishToken>`。
 * 抽成纯函数既便于单测，也让路由分流里不散落 URL 解析逻辑。
 */

/** 投放链接的令牌参数名（§3.19 约定） */
export const PUBLISH_TOKEN_PARAM = 'token';

/**
 * 从 location.search 解析投放令牌（入参可带或不带前导 `?`）。
 * 缺失、为空串或纯空白一律返回空串 —— 调用方据此沿用既有的登录态 + 权限链路，
 * 保证「URL 不带 token 时鉴权口径完全不变」。
 */
export function resolvePublishToken(search: string): string {
  if (!search) return '';
  const query = search.startsWith('?') ? search.slice(1) : search;
  if (!query) return '';
  return (new URLSearchParams(query).get(PUBLISH_TOKEN_PARAM) ?? '').trim();
}
