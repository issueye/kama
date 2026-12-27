/**
 * BI 的 HTTP 出口：全部实现由框架维护。
 *
 * 迁移前这里是一份自建 Axios 单例（令牌注入、401 静默刷新、错误解包、RequestID 追踪），
 * 与其余宿主逐份复制；现在只做薄桥接——业务页面继续 `import ... from '@/api/http'`，
 * 而单例、刷新队列与错误呈现只有框架一份实现（@aluka/admin-web）。
 */
import { addAuthFreePaths } from '@aluka/admin-web';

// 免登录投放通道（DOC-04 §3.19）：观众没有令牌，命中这些路径时框架不注入令牌，
// 也不会因 401 清登录态或跳登录页。
addAuthFreePaths('/publish/screens/');

export {
  ApiError,
  NETWORK_ERROR,
  http,
  request,
  addAuthFreePaths,
} from '@aluka/admin-web';
export type { RequestOptions } from '@aluka/admin-web';
