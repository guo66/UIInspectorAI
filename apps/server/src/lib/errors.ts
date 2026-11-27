/** 统一业务错误：携带 HTTP 状态码、稳定错误码与可选的字段级详情 */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode = 400,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError('BAD_REQUEST', message, 400, details);

export const notFound = (message = '资源不存在') => new AppError('NOT_FOUND', message, 404);

export const conflict = (message: string) => new AppError('CONFLICT', message, 409);

export const unauthorized = (message = '未授权') => new AppError('UNAUTHORIZED', message, 401);

/** 浏览器插件通道鉴权失败；与普通 401 区分，便于插件提示重新配对 */
export const extensionUnauthorized = (message = '插件未授权，请检查扩展设置中的连接 token') =>
  new AppError('EXTENSION_UNAUTHORIZED', message, 401);

export const forbidden = (message: string) => new AppError('FORBIDDEN', message, 403);

/** 插件登录态不可用：结构为空、与项目不同源或已失效 */
export const sessionInvalid = (message = '登录态无效，请重新登录后导入') =>
  new AppError('SESSION_INVALID', message, 400);

/** 项目既没有巡检页面也没有可用方案 */
export const noInspectionTarget = (message = '该项目没有可巡检的页面') =>
  new AppError('NO_INSPECTION_TARGET', message, 400);

/** 基线来源不可用：页面结果不属于该项目、非成功页或缺少截图 */
export const baselineSourceInvalid = (message: string, details?: unknown) =>
  new AppError('BASELINE_SOURCE_INVALID', message, 400, details);

export const internal = (message = '服务内部错误', details?: unknown) =>
  new AppError('INTERNAL', message, 500, details);
