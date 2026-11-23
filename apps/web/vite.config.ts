import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

/**
 * 运行参数按环境注入，便于各工作区使用独立端口：
 * UI_API_TARGET 后端地址（默认本地 3001）、UI_WEB_PORT/UI_WEB_HOST 前端监听（默认 5173/localhost）。
 */
const apiTarget = process.env.UI_API_TARGET ?? 'http://127.0.0.1:3001';
const webPort = Number(process.env.UI_WEB_PORT ?? 5173);
const webHost = process.env.UI_WEB_HOST ?? 'localhost';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: webPort,
    host: webHost,
    strictPort: Boolean(process.env.UI_WEB_PORT),
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
