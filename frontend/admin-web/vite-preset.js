/**
 * 宿主接入预设（@aluka/admin-web）
 *
 * 把「必须与框架同步、漏了却不会报错」的两处配置收敛到这一个文件，宿主只 import 一次：
 *
 * 1. Tailwind 扫描范围
 *    `@aluka/admin-web` 与 `chestnut` 都是「只出 JS、不出 CSS」的库（库构建里没有 CSS 产物），
 *    宿主样式完全依赖 Tailwind 扫源码生成工具类。漏扫不报错，只是静默丢类——
 *    历史故障：漏扫 admin-web 时，初始化向导的左栏因缺少 `.lg\:flex` 永久 `display:none`，
 *    表单容器因缺少 `max-w-[min(100%,440px)]` 铺满整屏。
 *
 * 2. Vite 预打包排除
 *    两个库都是 `file:` 依赖的**本地副本**（宿主 node_modules 下是安装当时的快照）。
 *    若被 vite 预打包进 `node_modules/.vite/deps`，其内容变更不会使缓存失效（缓存键只含
 *    lockfile 与 config），于是"改了库、重启了 dev server、页面还是旧代码"。
 *    排除后 dev 直接读副本文件：改完库只需重装副本 + 刷新页面，不必清缓存。
 *
 * 路径按 monorepo 布局约定：宿主位于 `<repo>/<system>/web/`，
 * 因此这里的 `../../frontend/...` 恰好命中框架源码；宿主不是这个布局时需自行传入。
 */

/** 框架源码路径（相对宿主 web/ 目录的 Tailwind content 片段） */
export const FRAMEWORK_CONTENT = [
  '../../frontend/chestnut/src/**/*.{ts,tsx}',
  '../../frontend/admin-web/src/**/*.{ts,tsx}',
];

/** 需要从 vite 预打包中排除的本地库（否则库内容变更后 dev 仍跑旧代码） */
export const LOCAL_LIBRARIES = ['chestnut', '@aluka/admin-web'];

/** 生成宿主 Tailwind content：宿主自身 glob + 框架源码，避免手写漏项 */
export function tailwindContent(hostGlobs = ['./index.html', './src/**/*.{ts,tsx}']) {
  return [...hostGlobs, ...FRAMEWORK_CONTENT];
}

/** 生成宿主 vite optimizeDeps 配置 */
export function viteOptimizeDeps() {
  return { exclude: [...LOCAL_LIBRARIES] };
}
