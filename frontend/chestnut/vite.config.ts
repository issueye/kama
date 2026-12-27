import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import dts from 'vite-plugin-dts';

/**
 * 库构建（npm run build:lib）：
 * - 单入口 src/index.ts，产出 dist/index.js（ESM）与 dist/index.cjs（CJS）；
 * - react / react-dom / countup.js 外置，由宿主提供；
 * - 类型经 vite-plugin-dts 打包为单文件 dist/index.d.ts；
 * - 样式不走本构建，由 tailwind CLI 单独产出 dist/chestnut.css（npm run build:css），
 *   避免把 Tailwind 产物耦合进 JS 构建管线。
 */
export default defineConfig({
  plugins: [
    react(),
    dts({
      include: ['src'],
      outDir: 'dist',
      rollupTypes: true,
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    cssCodeSplit: false,
    lib: {
      entry: 'src/index.ts',
      name: 'Chestnut',
      formats: ['es', 'cjs'],
      fileName: (format) => (format === 'es' ? 'index.js' : 'index.cjs'),
    },
    rollupOptions: {
      external: ['react', 'react-dom', 'react/jsx-runtime', 'countup.js'],
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    testTimeout: 15_000,
  },
});
