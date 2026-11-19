import type { ProjectDto } from '@shared';
import { http } from './client';

export interface ProjectPayload {
  name: string;
  baseUrl: string;
  loginUrl?: string;
  loginType: 'form' | 'cookie' | 'none';
  username?: string;
  password?: string;
  routes: { name: string; path: string }[];
  aiEnabled: boolean;
}

export const projectsApi = {
  list: () => http.get<ProjectDto[]>('/projects'),
  get: (id: string) => http.get<ProjectDto>(`/projects/${id}`),
  create: (payload: ProjectPayload) => http.post<ProjectDto>('/projects', payload),
  update: (id: string, payload: Partial<ProjectPayload>) => http.put<ProjectDto>(`/projects/${id}`, payload),
  remove: (id: string) => http.delete(`/projects/${id}`),
};

export interface HealthPayload {
  status: string;
  version: string;
  env: string;
  uptimeSec: number;
  db: boolean;
  ai: { enabled: boolean; provider: string; hasApiKey: boolean };
  browser: { channel: string; headless: boolean };
  allowedHosts: string[];
}

export const systemApi = {
  health: () => http.get<HealthPayload>('/health'),
};
