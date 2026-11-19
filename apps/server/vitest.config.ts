import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@uiai/shared': path.resolve(here, '../../packages/shared/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // 测试必须确定性：固定使用 mock provider，避免读到本地 .env 里的真实 Key 而发起网络请求
    env: {
      NODE_ENV: 'test',
      AI_ENABLED: 'true',
      AI_PROVIDER: 'mock',
      AI_API_KEY: '',
      ALLOWED_HOSTS: '127.0.0.1,localhost',
    },
  },
});
