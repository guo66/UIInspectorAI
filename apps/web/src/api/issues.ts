import type {
  ConsoleEntry,
  DomSummary,
  InteractionStepLog,
  IssueDto,
  NetworkEntry,
  VisualDiffSummary,
} from '@shared';
import { http } from './client';

export interface PageRaw {
  id: string;
  url: string;
  consoleLog: ConsoleEntry[];
  networkLog: NetworkEntry[];
  domSummary: DomSummary | null;
  /** req#1：该页视觉比对摘要；未比对为 null */
  visualDiff?: VisualDiffSummary | null;
  /** req#1：该页交互步骤执行记录；未配置交互为空数组 */
  interactionLog?: InteractionStepLog[];
}

export const pagesApi = {
  get: (id: string) => http.get<PageRaw>(`/pages/${id}`),
};

/** 视觉差异聚类（规则 evidence.kind === 'visual-diff'） */
export interface VisualDiffClusterEvidence {
  bbox: { x: number; y: number; width: number; height: number };
  pixels: number;
  cropIndex?: number;
}

export interface VisualDiffEvidence {
  kind: 'visual-diff';
  ratio: number;
  diffPixels?: number;
  clusters: VisualDiffClusterEvidence[];
  threshold: number;
  pixelTolerance: number;
  baselineWidth?: number;
  baselineHeight?: number;
  baselineId?: string;
}

/** 交互证据（点击无响应 kind='interaction'，表单提交 kind='form-submit'） */
export interface InteractionSignals {
  domChanged: boolean;
  networkSent: boolean;
  routeChanged: boolean;
  visibleFeedback: boolean;
}

export interface InteractionEvidence {
  kind: 'interaction' | 'form-submit';
  stepIndex: number;
  stepType?: string;
  label?: string;
  routePath?: string;
  outcome?: string;
  signals?: InteractionSignals;
  durationMs?: number;
  timeoutMs?: number;
  expect?: string;
  elementText?: string;
  pageUrl?: string;
  submitEnabled?: boolean;
  submitWindowMs?: number;
  request?: {
    url: string;
    method?: string;
    status?: number;
    durationMs?: number;
    failure?: string;
  };
  feedback?: { kind?: string; explicitError?: boolean; text?: string };
}

export interface ApiStructureMismatch {
  path: string;
  expected: string;
  actual: string;
}

export interface ApiStructureEvidence {
  kind: 'api-structure';
  url: string;
  method: string;
  status: number;
  contentType?: string;
  bodyBytes?: number;
  bodyPreview?: string;
  bodyTruncated?: boolean;
  expectation?: string | null;
  mismatches?: ApiStructureMismatch[];
  violations?: unknown;
  blankLinked?: boolean;
}

export type IssueEvidence =
  | VisualDiffEvidence
  | InteractionEvidence
  | ApiStructureEvidence
  | (Record<string, unknown> & { kind?: string });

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
