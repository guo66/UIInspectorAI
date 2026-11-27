import type { InspectionPlanDto, InteractionStep, PlanState } from '@shared';
import { http } from './client';

export interface DiscoveryResult {
  plan: InspectionPlanDto;
  scanned: number;
  menuClicks: number;
  jumpsAdded: number;
  jumpControls: number;
}

export interface InteractionDiscoveryResult {
  plan: InspectionPlanDto | null;
  controls: number;
  attempted: number;
  urlChanged: number;
  duplicates: number;
  added: number;
  statesAdded: number;
  aiUsed: boolean;
  aiSelected: number;
  aiError?: string;
}

export interface PlanPagePayload {
  id?: string;
  name: string;
  path: string;
  enabled: boolean;
  steps?: InteractionStep[];
  states?: PlanState[];
}

export const plansApi = {
  list: (projectId: string) => http.get<InspectionPlanDto[]>(`/projects/${projectId}/plans`),
  active: (projectId: string) => http.get<InspectionPlanDto>(`/projects/${projectId}/plans/active`),
  /** 取可编辑草稿；没有草稿时服务端从当前执行方案复制 */
  draft: (projectId: string) => http.post<InspectionPlanDto>(`/projects/${projectId}/plans/draft`, {}),
  discover: (projectId: string) =>
    http.post<DiscoveryResult>(`/projects/${projectId}/plans/discover`, {}, { timeout: 180000 }),
  discoverInteractions: (projectId: string, path?: string) =>
    http.post<InteractionDiscoveryResult>(
      `/projects/${projectId}/plans/discover-interactions`,
      path ? { path } : {},
      { timeout: 180000 },
    ),
  update: (
    projectId: string,
    planId: string,
    pages: { id: string; name: string; enabled: boolean; steps: InteractionStep[]; states: PlanState[] }[],
    submitEnabled: boolean,
  ) => http.put<InspectionPlanDto>(`/projects/${projectId}/plans/${planId}`, { pages, submitEnabled }),
  /** 整表保存页面：支持新增、删除与改路径 */
  savePages: (projectId: string, planId: string, pages: PlanPagePayload[], submitEnabled: boolean) =>
    http.put<InspectionPlanDto>(`/projects/${projectId}/plans/${planId}/pages`, { pages, submitEnabled }),
  dedupe: (projectId: string, planId: string) =>
    http.post<InspectionPlanDto>(`/projects/${projectId}/plans/${planId}/dedupe`, {}),
  activate: (projectId: string, planId: string) =>
    http.post<InspectionPlanDto>(`/projects/${projectId}/plans/${planId}/activate`, {}),
};
