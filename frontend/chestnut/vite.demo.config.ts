import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 演示站（playground/）构建：
 * - `npm run dev` 起本地开发服务，`chestnut` 别名直指 src 源码，改组件即时热更；
 * - `npm run build:demo` 产出静态演示页（demo 下同样走源码别名，验证的是组件实现本身；
 *   发布产物的验证由 `npm run build` + `npm run smoke` 负责）。
 */
export default defineConfig({
  // 入口与页面源码都在 playground/ 下；别名用绝对路径，不受 root 影响
  root: 'playground',
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // 组件一律从 'chestnut' 导入，模拟库消费者的真实用法
      chestnut: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5175,
    host: '127.0.0.1',
  },
  preview: {
    port: 4175,
    host: '127.0.0.1',
  },
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true,
    sourcemap: false,
  },
});
