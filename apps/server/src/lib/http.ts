/** 统一成功响应包装 */
export function ok<T>(data: T): { ok: true; data: T } {
  return { ok: true, data };
}
