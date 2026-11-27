import type {
  ApiExpectation,
  InteractionConfig,
  LoginConfig,
  ProjectDto,
  VisualBaselineDto,
  VisualConfig,
} from '@shared';
import { http } from './client';

export interface ProjectPayload {
  name: string;
  baseUrl: string;
  loginUrl?: string;
  loginType: 'form' | 'cookie' | 'none';
  username?: string;
  password?: string;
  /** 登录页选择器与多步登录；缺省表示沿用服务端存量配置 */
  loginConfig?: LoginConfig;
  routes: { name: string; path: string }[];
  aiEnabled: boolean;
  /** 巡检增强：交互步骤与提交开关；缺省表示沿用服务端存量配置 */
  interactionConfig?: InteractionConfig;
  /** 巡检增强：接口结构期望 */
  apiExpectations?: ApiExpectation[];
  /** 巡检增强：视觉比对开关与阈值 */
  visualConfig?: VisualConfig;
}

export const projectsApi = {
  list: () => http.get<ProjectDto[]>('/projects'),
  get: (id: string) => http.get<ProjectDto>(`/projects/${id}`),
  create: (payload: ProjectPayload) => http.post<ProjectDto>('/projects', payload),
  update: (id: string, payload: Partial<ProjectPayload>) => http.put<ProjectDto>(`/projects/${id}`, payload),
  remove: (id: string) => http.delete(`/projects/${id}`),
};

export interface ElementCandidate {
  selector: string;
  label: string;
  role: string;
  text: string;
  action: 'click' | 'fill';
  value?: string;
}

export const elementsApi = {
  list: (projectId: string, path: string) =>
    http.post<ElementCandidate[]>(`/projects/${projectId}/element-candidates`, { path }, { timeout: 30000 }),
};

export const baselinesApi = {
  list: (projectId: string) => http.get<VisualBaselineDto[]>(`/projects/${projectId}/baselines`),
  /** 用同项目某次巡检的成功页截图覆盖该路由基线；覆盖写，可幂等重试 */
  upsert: (projectId: string, payload: { routePath: string; pageResultId: string }) =>
    http.post<VisualBaselineDto>(`/projects/${projectId}/baselines`, payload),
  remove: (projectId: string, baselineId: string) =>
    http.delete(`/projects/${projectId}/baselines/${baselineId}`),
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
