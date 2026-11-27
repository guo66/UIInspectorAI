import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios';
import { ElMessage } from 'element-plus';
import type { ApiResponse } from '@shared';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const instance = axios.create({ baseURL: '/api', timeout: 30000 });

instance.interceptors.response.use(
  (response) => response,
  (error) => {
    const body = error?.response?.data as ApiResponse<unknown> | undefined;
    if (body && body.ok === false) {
      return Promise.reject(new ApiError(body.error.message, body.error.code, body.error.details));
    }
    return Promise.reject(new ApiError(error?.message ?? '网络请求失败', 'NETWORK'));
  },
);

function pick<T>(body: ApiResponse<T>): T {
  if (body.ok) return body.data;
  throw new ApiError(body.error.message, body.error.code, body.error.details);
}

export const http = {
  get: async <T>(url: string, params?: Record<string, unknown>): Promise<T> => {
    const res = await instance.get<ApiResponse<T>>(url, { params });
    return pick(res.data);
  },
  post: async <T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> => {
    const res = await instance.post<ApiResponse<T>>(url, data, config);
    return pick(res.data);
  },
  put: async <T>(url: string, data?: unknown): Promise<T> => {
    const res = await instance.put<ApiResponse<T>>(url, data);
    return pick(res.data);
  },
  delete: async (url: string): Promise<void> => {
    const res: AxiosResponse = await instance.delete(url);
    if (res.status !== 204) pick(res.data as ApiResponse<void>);
  },
};

/** 统一的错误提示 */
export function toastError(error: unknown): void {
  const message = error instanceof ApiError ? error.message : String(error);
  ElMessage.error(message);
}
