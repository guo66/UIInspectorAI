import type { z } from 'zod';
import { badRequest } from './errors.js';

/** 统一 Zod 校验：失败转换为 400 + 字段级 details */
export function parseWith<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw badRequest(
      '参数校验失败',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.') || '(root)',
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export function parseId(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 64) {
    throw badRequest('非法的 ID');
  }
  return raw;
}
