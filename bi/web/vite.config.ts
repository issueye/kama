import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteOptimizeDeps } from '../../frontend/admin-web/vite-preset.js';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // chestnut 与 @aluka/admin-web 都是 file: 依赖（.npmrc 的 install-links=true 会把它们拷成真实目录）。
  // 框架预设把两者从预打包里排除：dev 直接读 node_modules/<pkg>/dist，重建库后刷新页面即可，
  // 不再需要清 node_modules/.vite（判据与生效链条见 frontend/admin-web/README.md《接入防错清单》）。
  optimizeDeps: viteOptimizeDeps(),
  server: {
    port: 5181,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8099',
        changeOrigin: true,
      },
    },
  },
  // 生产构建预览（vite preview）：与 dev 同源代理，便于验证构建产物而不依赖 esbuild dev 服务
  preview: {
    port: 4181,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8099',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: '../server/internal/static/dist',
    // outDir 在项目根之外，vite 默认不清空；必须显式开启，否则上一轮构建的旧哈希文件会
    // 累积残留，且 index.html 若被外部脚本回写会导致 exe 内嵌新旧混杂的产物。
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // 分包策略：只把体积最大的 echarts 单独切出去。
        // 注意：不要单独切 react-router / zustand / axios —— 框架包（@aluka/admin-web）
        // 与这些库互相引用，拆成不同 chunk 会形成 chunk 环，入口先求值到 react-router 时
        // React 尚未初始化（createContext of undefined），表现为整页白屏。
        manualChunks(id) {
          if (id.includes('node_modules') && (id.includes('echarts') || id.includes('zrender'))) {
            return 'vendor-echarts';
          }
          return null;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    // 用例默认 5s 超时在并行负载下偶发超限（如 batchOperations 基线 ~2.5s），放宽到 15s
    testTimeout: 15_000,
    server: {
      // chestnut 走 dist 产物（dist/index.js）且依赖外置了 CJS 的 countup.js，
      // Node 原生 ESM 无法解析其具名导出（CountUp）导致测试套件在导入阶段崩溃。
      // 这里让 Vitest 用 Vite 管线转换本地库（并对 CJS 依赖做 interop），
      // 只影响测试运行时，不改变 dev/build 行为。
      deps: {
        inline: ['chestnut', '@aluka/admin-web'],
      },
    },
  },
});
