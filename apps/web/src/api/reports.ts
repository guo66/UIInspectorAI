import type { InspectionDto, IssueDto, OverviewStats, PageResultDto } from '@shared';
import { http } from './client';

export const statsApi = {
  overview: () => http.get<OverviewStats>('/stats/overview'),
};

export interface ReportPayload {
  inspection: InspectionDto;
  pages: PageResultDto[];
  issues: IssueDto[];
  summary: {
    totalIssues: number;
    bySeverity: { severity: string; count: number }[];
    byType: { type: string; count: number }[];
    byPage: { routeName: string | null; url: string; count: number }[];
    diagnosedCount: number;
    aiFailedCount: number;
  };
  generatedAt: string;
}

export const reportsApi = {
  get: (inspectionId: string) => http.get<ReportPayload>(`/inspections/${inspectionId}/report`),
  exportUrl: (inspectionId: string) => `/api/inspections/${inspectionId}/report/export`,
};
