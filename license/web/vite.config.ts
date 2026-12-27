import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteOptimizeDeps } from '../../frontend/admin-web/vite-preset.js';

export default defineConfig({
  plugins: [react()],
  // 本地库（chestnut / @aluka/admin-web）不进预打包：其内容是 file: 副本，被预打包后变更不会使缓存失效
  optimizeDeps: viteOptimizeDeps(),
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5189,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:7800',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4174,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:7800',
        changeOrigin: true,
      },
    },
  },
  build: {
    // 直接产出进 Go 内嵌目录（license/server/internal/static/dist）；emptyOutDir 允许清空仓库内路径
    outDir: '../server/internal/static/dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
