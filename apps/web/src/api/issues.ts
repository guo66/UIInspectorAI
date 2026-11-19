import type { ConsoleEntry, DomSummary, IssueDto, NetworkEntry } from '@shared';
import { http } from './client';

export interface PageRaw {
  id: string;
  url: string;
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
  domSummary: DomSummary | null;
}

export const pagesApi = {
  get: (id: string) => http.get<PageRaw>(`/pages/${id}`),
};

export interface IssueDetail extends IssueDto {
  elementTag: string | null;
  elementText: string | null;
  evidence: Record<string, unknown>;
  screenshotUrl: string | null;
  routeName: string | null;
  hasSnapshot: boolean;
  diagnosis: {
    isIssue: boolean;
    severity: string;
    category: string;
    title: string;
    description: string;
    rootCause: string | null;
    suggestion: string | null;
    confidence: number | null;
    model: string | null;
    latencyMs: number | null;
  } | null;
}

export const issuesApi = {
  list: (params?: { inspectionId?: string; projectId?: string; severity?: string; type?: string; limit?: number }) =>
    http.get<IssueDto[]>('/issues', params as Record<string, unknown> | undefined),
  get: (id: string) => http.get<IssueDetail>(`/issues/${id}`),
};
