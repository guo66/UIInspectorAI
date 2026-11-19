import type { InspectionDto, InspectionProgress, PageResultDto } from '@shared';
import { http } from './client';

export const inspectionsApi = {
  list: (params?: { projectId?: string; limit?: number }) =>
    http.get<InspectionDto[]>('/inspections', params as Record<string, unknown> | undefined),
  start: (projectId: string) => http.post<{ inspectionId: string }>(`/projects/${projectId}/inspections`),
  get: (id: string) =>
    http.get<{ inspection: InspectionDto; pages: PageResultDto[] }>(`/inspections/${id}`),
  progress: (id: string) => http.get<InspectionProgress>(`/inspections/${id}/progress`),
};
