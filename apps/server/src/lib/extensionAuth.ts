import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { extensionUnauthorized } from './errors.js';

const TOKEN_FILE = path.join(config.dataDir, 'extension-token');
let cached: string | null = null;

/**
 * 插件 token：优先用 EXTENSION_TOKEN，否则读取/生成 data/extension-token。
 * 该文件只在本机保存，不随代码提交。
 */
export function getExtensionToken(): string {
  if (cached) return cached;
  if (config.extension.token) {
    cached = config.extension.token;
    return cached;
  }

  fs.mkdirSync(config.dataDir, { recursive: true });
  if (fs.existsSync(TOKEN_FILE)) {
    const existing = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (existing) {
      cached = existing;
      return cached;
    }
  }

  const token = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(TOKEN_FILE, token, { encoding: 'utf8', mode: 0o600 });
  cached = token;
  return cached;
}

export function assertExtensionAuth(raw: string | string[] | undefined): void {
  const expected = Buffer.from(getExtensionToken());
  const providedRaw = Array.isArray(raw) ? raw[0] : raw;
  if (!providedRaw) throw extensionUnauthorized();

  const provided = Buffer.from(providedRaw);
  // timingSafeEqual 要求等长，长度不同直接拒绝，避免异常暴露信息
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    throw extensionUnauthorized();
  }
}
