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

export const plansApi = {
  list: (projectId: string) => http.get<InspectionPlanDto[]>(`/projects/${projectId}/plans`),
  active: (projectId: string) => http.get<InspectionPlanDto>(`/projects/${projectId}/plans/active`),
  discover: (projectId: string) =>
    http.post<DiscoveryResult>(`/projects/${projectId}/plans/discover`, {}, { timeout: 120000 }),
  discoverInteractions: (projectId: string) =>
    http.post<InteractionDiscoveryResult>(
      `/projects/${projectId}/plans/discover-interactions`,
      {},
      { timeout: 120000 },
    ),
  update: (
    projectId: string,
    planId: string,
    pages: { id: string; name: string; enabled: boolean; steps: InteractionStep[]; states: PlanState[] }[],
    submitEnabled: boolean,
  ) => http.put<InspectionPlanDto>(`/projects/${projectId}/plans/${planId}`, { pages, submitEnabled }),
  dedupe: (projectId: string, planId: string) =>
    http.post<InspectionPlanDto>(`/projects/${projectId}/plans/${planId}/dedupe`, {}),
  activate: (projectId: string, planId: string) =>
    http.post<InspectionPlanDto>(`/projects/${projectId}/plans/${planId}/activate`, {}),
};
