/** vite-preset.js 的类型声明（供宿主的 TS 配置 import 时获得类型） */

/** 框架源码路径（相对宿主 web/ 目录的 Tailwind content 片段） */
export declare const FRAMEWORK_CONTENT: string[];

/** 需要从 vite 预打包中排除的本地库 */
export declare const LOCAL_LIBRARIES: string[];

/** 生成宿主 Tailwind content：宿主自身 glob + 框架源码 */
export declare function tailwindContent(hostGlobs?: string[]): string[];

/** 生成宿主 vite optimizeDeps 配置 */
export declare function viteOptimizeDeps(): { exclude: string[] };
