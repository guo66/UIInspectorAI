import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { internal } from './errors.js';

/** 相对 storage 的子目录 */
export type StorageBucket = 'screenshots' | 'snapshots' | 'reports' | 'visual-baselines' | 'visual-diffs';

export function bucketDir(bucket: StorageBucket, subId?: string): string {
  const dir = path.join(config.storageDir, bucket, ...(subId ? [subId] : []));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** 生成相对 storageDir 的存储路径（统一使用正斜杠，便于跨平台存储与 URL 拼接） */
export function toRelativeStoragePath(bucket: StorageBucket, subId: string, fileName: string): string {
  return [bucket, subId, fileName].join('/');
}

export function absoluteFromRelative(relPath: string): string {
  const abs = path.resolve(config.storageDir, relPath);
  const root = path.resolve(config.storageDir);
  // 防目录穿越：解析结果必须仍在 storage 根目录内
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw internal('非法的存储路径');
  }
  return abs;
}

export function writeStorageFile(relPath: string, data: Buffer | string): void {
  const abs = absoluteFromRelative(relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
}

export function readStorageFile(relPath: string): Buffer | null {
  const abs = absoluteFromRelative(relPath);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs);
}
