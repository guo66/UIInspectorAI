import { execSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });

execSync('npx vite build', { stdio: 'inherit' });

// 内容脚本必须是经典脚本（动态注入时按文件执行），单独用 esbuild 打 IIFE
await build({
  entryPoints: ['src/content.ts'],
  bundle: true,
  format: 'iife',
  target: 'chrome114',
  outfile: 'dist/content.js',
  logLevel: 'info',
});

// 主世界采集脚本：Console/fetch/XHR 钩子必须在页面主世界执行
await build({
  entryPoints: ['src/main-collector.ts'],
  bundle: true,
  format: 'iife',
  target: 'chrome114',
  outfile: 'dist/collector-main.js',
  logLevel: 'info',
});
